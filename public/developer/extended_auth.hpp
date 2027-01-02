#pragma once
// Extended license client for C++ (Windows).
//
// Single header. Needs only WinHTTP, which ships with Windows.
//   MSVC : cl /std:c++17 /EHsc main.cpp winhttp.lib
//   MinGW: g++ -std=c++17 main.cpp -lwinhttp -o loader.exe
//
// Flow:
//   extended::Auth auth("https://extended-store.netlify.app", "fortnite-external");
//   if (!auth.login(key)) { show auth.message(); }
//   ... open your cheat ...
//   auth.check()   // call while it runs; false means stop
//
// Each key only works for the product slug it was bought for:
//   fortnite-external, rust-external, minecraft-external, roblox-loader
// An All-Access Pass key works for any of those four slugs.
//
// Endpoints (your own store, keys come from paid orders):
//   POST /api/auth/login   { key, hwid, product } -> sessionToken + license info
//   POST /api/auth/check   { sessionToken, hwid } -> valid + license info
//   POST /api/auth/logout  { sessionToken }
//   POST /api/loader/heartbeat  { key, hwid, product, sessionToken, version, state, ... }
//   GET  /api/loader/version?product=<slug> -> latest loader version + notes

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif

#include <windows.h>
#include <winhttp.h>

#include <cctype>
#include <cstdint>
#include <cstdio>
#include <string>
#include <vector>

#ifdef _MSC_VER
#pragma comment(lib, "winhttp.lib")
#endif

namespace extended {
namespace detail {

inline std::wstring widen(const std::string& value) {
    if (value.empty()) return std::wstring();
    const int count = MultiByteToWideChar(CP_UTF8, 0, value.c_str(), static_cast<int>(value.size()), nullptr, 0);
    if (count <= 0) return std::wstring();
    std::wstring wide(static_cast<size_t>(count), L'\0');
    MultiByteToWideChar(CP_UTF8, 0, value.c_str(), static_cast<int>(value.size()), &wide[0], count);
    return wide;
}

inline std::string trimTrailingSlashes(std::string value) {
    while (!value.empty() && value[value.size() - 1] == '/') value.erase(value.size() - 1);
    return value;
}

inline bool isSpace(char c) {
    return c == ' ' || c == '\t' || c == '\r' || c == '\n';
}

inline std::string jsonEscape(const std::string& value) {
    std::string out;
    for (size_t i = 0; i < value.size(); ++i) {
        const char c = value[i];
        switch (c) {
            case '"': out += "\\\""; break;
            case '\\': out += "\\\\"; break;
            case '\n': out += "\\n"; break;
            case '\r': out += "\\r"; break;
            case '\t': out += "\\t"; break;
            default:
                if (static_cast<unsigned char>(c) < 0x20) out += ' ';
                else out += c;
                break;
        }
    }
    return out;
}

// POST a JSON body and return the response text. statusOut gets the HTTP status.
inline std::string httpPost(const std::string& url, const std::string& body, int& statusOut, std::string& error) {
    statusOut = 0;
    const std::wstring wideUrl = widen(url);

    URL_COMPONENTS parts;
    ZeroMemory(&parts, sizeof(parts));
    parts.dwStructSize = sizeof(parts);
    wchar_t host[256] = {0};
    wchar_t path[1024] = {0};
    parts.lpszHostName = host;
    parts.dwHostNameLength = 255;
    parts.lpszUrlPath = path;
    parts.dwUrlPathLength = 1023;
    if (!WinHttpCrackUrl(wideUrl.c_str(), static_cast<DWORD>(wideUrl.size()), 0, &parts)) {
        error = "The API URL is not valid.";
        return std::string();
    }
    const bool secure = parts.nScheme == INTERNET_SCHEME_HTTPS;

    HINTERNET session = WinHttpOpen(
        L"ExtendedAuth/1.0", WINHTTP_ACCESS_TYPE_DEFAULT_PROXY, WINHTTP_NO_PROXY_NAME, WINHTTP_NO_PROXY_BYPASS, 0);
    if (!session) {
        error = "WinHTTP could not start.";
        return std::string();
    }
    WinHttpSetTimeouts(session, 15000, 15000, 15000, 15000);

    HINTERNET connect = WinHttpConnect(session, host, parts.nPort, 0);
    HINTERNET request = connect
        ? WinHttpOpenRequest(connect, L"POST", path, nullptr, WINHTTP_NO_REFERER, WINHTTP_DEFAULT_ACCEPT_TYPES,
              secure ? WINHTTP_FLAG_SECURE : 0)
        : nullptr;
    if (!request) {
        error = "Could not connect to the license server.";
        if (connect) WinHttpCloseHandle(connect);
        WinHttpCloseHandle(session);
        return std::string();
    }

    const wchar_t* headers = L"Content-Type: application/json\r\nAccept: application/json\r\n";
    BOOL ok = WinHttpSendRequest(request, headers, static_cast<DWORD>(-1L), const_cast<char*>(body.data()),
        static_cast<DWORD>(body.size()), static_cast<DWORD>(body.size()), 0);
    if (ok) ok = WinHttpReceiveResponse(request, nullptr);
    if (!ok) {
        error = "Could not reach the license server (error " + std::to_string(GetLastError()) + ").";
        WinHttpCloseHandle(request);
        WinHttpCloseHandle(connect);
        WinHttpCloseHandle(session);
        return std::string();
    }

    DWORD status = 0;
    DWORD statusSize = sizeof(status);
    if (!WinHttpQueryHeaders(request, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            WINHTTP_HEADER_NAME_BY_INDEX, &status, &statusSize, WINHTTP_NO_HEADER_INDEX)) {
        status = 0;
    }
    statusOut = static_cast<int>(status);

    std::string response;
    for (;;) {
        DWORD available = 0;
        if (!WinHttpQueryDataAvailable(request, &available) || available == 0) break;
        std::vector<char> buffer(available);
        DWORD read = 0;
        if (!WinHttpReadData(request, buffer.data(), available, &read) || read == 0) break;
        response.append(buffer.data(), read);
    }

    WinHttpCloseHandle(request);
    WinHttpCloseHandle(connect);
    WinHttpCloseHandle(session);
    return response;
}

// Position just after the colon for "key": value. npos when the key is missing.
inline size_t jsonValueStart(const std::string& json, const std::string& key) {
    const std::string needle = "\"" + key + "\"";
    size_t pos = 0;
    while ((pos = json.find(needle, pos)) != std::string::npos) {
        size_t i = pos + needle.size();
        while (i < json.size() && isSpace(json[i])) ++i;
        if (i < json.size() && json[i] == ':') return i + 1;
        pos += needle.size();
    }
    return std::string::npos;
}

inline bool jsonString(const std::string& json, const std::string& key, std::string& out) {
    size_t i = jsonValueStart(json, key);
    if (i == std::string::npos) return false;
    while (i < json.size() && isSpace(json[i])) ++i;
    if (i >= json.size() || json[i] != '"') return false;
    ++i;
    std::string value;
    while (i < json.size()) {
        const char c = json[i++];
        if (c == '"') {
            out = value;
            return true;
        }
        if (c == '\\' && i < json.size()) {
            const char esc = json[i++];
            switch (esc) {
                case 'n': value += '\n'; break;
                case 'r': value += '\r'; break;
                case 't': value += '\t'; break;
                case '"': value += '"'; break;
                case '\\': value += '\\'; break;
                case '/': value += '/'; break;
                default: value += esc; break;
            }
        } else {
            value += c;
        }
    }
    return false;
}

inline bool jsonBool(const std::string& json, const std::string& key, bool& out) {
    size_t i = jsonValueStart(json, key);
    if (i == std::string::npos) return false;
    while (i < json.size() && isSpace(json[i])) ++i;
    if (json.compare(i, 4, "true") == 0) {
        out = true;
        return true;
    }
    if (json.compare(i, 5, "false") == 0) {
        out = false;
        return true;
    }
    return false;
}

// Percent-encode a query value.
inline std::string urlEncode(const std::string& value) {
    static const char* hex = "0123456789ABCDEF";
    std::string out;
    for (size_t i = 0; i < value.size(); ++i) {
        const unsigned char c = static_cast<unsigned char>(value[i]);
        if (std::isalnum(c) || c == '-' || c == '_' || c == '.' || c == '~') {
            out += static_cast<char>(c);
        } else {
            out += '%';
            out += hex[(c >> 4) & 0x0F];
            out += hex[c & 0x0F];
        }
    }
    return out;
}

// GET a URL and return the response text. statusOut gets the HTTP status.
// Parses the host and path+query by hand so query strings survive the request.
inline std::string httpGet(const std::string& url, int& statusOut, std::string& error) {
    statusOut = 0;
    const size_t schemeEnd = url.find("://");
    if (schemeEnd == std::string::npos) {
        error = "The API URL is not valid.";
        return std::string();
    }
    const std::string scheme = url.substr(0, schemeEnd);
    const bool secure = (scheme == "https" || scheme == "HTTPS");
    const size_t hostStart = schemeEnd + 3;
    const size_t pathStart = url.find('/', hostStart);
    const std::string host = url.substr(hostStart, (pathStart == std::string::npos ? url.size() : pathStart) - hostStart);
    const std::string path = pathStart == std::string::npos ? std::string("/") : url.substr(pathStart);
    if (host.empty()) {
        error = "The API URL is not valid.";
        return std::string();
    }
    const std::wstring wideHost = widen(host);
    const std::wstring widePath = widen(path);
    const INTERNET_PORT port = secure ? INTERNET_DEFAULT_HTTPS_PORT : INTERNET_DEFAULT_HTTP_PORT;

    HINTERNET session = WinHttpOpen(
        L"ExtendedAuth/1.0", WINHTTP_ACCESS_TYPE_DEFAULT_PROXY, WINHTTP_NO_PROXY_NAME, WINHTTP_NO_PROXY_BYPASS, 0);
    if (!session) {
        error = "WinHTTP could not start.";
        return std::string();
    }
    WinHttpSetTimeouts(session, 15000, 15000, 15000, 15000);

    HINTERNET connect = WinHttpConnect(session, wideHost.c_str(), port, 0);
    HINTERNET request = connect
        ? WinHttpOpenRequest(connect, L"GET", widePath.c_str(), nullptr, WINHTTP_NO_REFERER,
              WINHTTP_DEFAULT_ACCEPT_TYPES, secure ? WINHTTP_FLAG_SECURE : 0)
        : nullptr;
    if (!request) {
        error = "Could not connect to the license server.";
        if (connect) WinHttpCloseHandle(connect);
        WinHttpCloseHandle(session);
        return std::string();
    }

    const wchar_t* headers = L"Accept: application/json\r\n";
    BOOL ok = WinHttpSendRequest(request, headers, static_cast<DWORD>(-1L), WINHTTP_NO_REQUEST_DATA, 0, 0, 0);
    if (ok) ok = WinHttpReceiveResponse(request, nullptr);
    if (!ok) {
        error = "Could not reach the license server (error " + std::to_string(GetLastError()) + ").";
        WinHttpCloseHandle(request);
        WinHttpCloseHandle(connect);
        WinHttpCloseHandle(session);
        return std::string();
    }

    DWORD status = 0;
    DWORD statusSize = sizeof(status);
    if (!WinHttpQueryHeaders(request, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            WINHTTP_HEADER_NAME_BY_INDEX, &status, &statusSize, WINHTTP_NO_HEADER_INDEX)) {
        status = 0;
    }
    statusOut = static_cast<int>(status);

    std::string response;
    for (;;) {
        DWORD available = 0;
        if (!WinHttpQueryDataAvailable(request, &available) || available == 0) break;
        std::vector<char> buffer(available);
        DWORD read = 0;
        if (!WinHttpReadData(request, buffer.data(), available, &read) || read == 0) break;
        response.append(buffer.data(), read);
    }

    WinHttpCloseHandle(request);
    WinHttpCloseHandle(connect);
    WinHttpCloseHandle(session);
    return response;
}

inline bool jsonNumber(const std::string& json, const std::string& key, long long& out) {
    size_t i = jsonValueStart(json, key);
    if (i == std::string::npos) return false;
    while (i < json.size() && isSpace(json[i])) ++i;
    if (i >= json.size()) return false;
    bool negative = false;
    if (json[i] == '-') {
        negative = true;
        ++i;
    }
    if (i >= json.size() || !std::isdigit(static_cast<unsigned char>(json[i]))) return false;
    long long value = 0;
    while (i < json.size() && std::isdigit(static_cast<unsigned char>(json[i]))) {
        if (value < 100000000000LL) value = value * 10 + (json[i] - '0');
        ++i;
    }
    out = negative ? -value : value;
    return true;
}

} // namespace detail

// Stable device ID from the PC name, C: drive serial and CPU count.
// A key locks to this ID on first login. Staff can reset it in Admin -> Keys.
inline std::string getHwid() {
    DWORD volumeSerial = 0;
    GetVolumeInformationA("C:\\", nullptr, 0, &volumeSerial, nullptr, nullptr, nullptr, 0);

    char computerName[MAX_COMPUTERNAME_LENGTH + 1] = {0};
    DWORD computerNameLength = MAX_COMPUTERNAME_LENGTH + 1;
    GetComputerNameA(computerName, &computerNameLength);

    SYSTEM_INFO systemInfo;
    GetNativeSystemInfo(&systemInfo);

    const std::string raw = std::string(computerName) + "|" + std::to_string(volumeSerial) + "|" +
                            std::to_string(static_cast<unsigned long long>(systemInfo.dwNumberOfProcessors));

    // FNV-1a 64-bit hash.
    unsigned long long hash = 1469598103934665603ULL;
    for (size_t i = 0; i < raw.size(); ++i) {
        hash ^= static_cast<unsigned char>(raw[i]);
        hash *= 1099511628211ULL;
    }

    char id[40];
    std::snprintf(id, sizeof(id), "EXTD-%016llX", static_cast<unsigned long long>(hash));
    return std::string(id);
}

class Auth {
public:
    Auth(const std::string& apiBase, const std::string& productSlug)
        : apiBase_(detail::trimTrailingSlashes(apiBase)), productSlug_(productSlug) {}

    // Check a license key and bind it to this device on first use.
    bool login(const std::string& key) {
        return login(key, getHwid());
    }

    bool login(const std::string& key, const std::string& hwid) {
        valid_ = false;
        httpStatus_ = 0;
        message_.clear();
        sessionToken_.clear();
        licenseKey_.clear();
        product_.clear();
        plan_.clear();
        expiresAt_.clear();
        hwid_.clear();
        daysLeft_ = -1;

        const std::string body = "{\"key\":\"" + detail::jsonEscape(key) + "\",\"hwid\":\"" + detail::jsonEscape(hwid) +
                                 "\",\"product\":\"" + detail::jsonEscape(productSlug_) + "\"}";
        std::string error;
        const std::string response = detail::httpPost(apiBase_ + "/api/auth/login", body, httpStatus_, error);
        if (response.empty()) {
            message_ = error.empty() ? "The license server did not respond." : error;
            return false;
        }

        bool success = false;
        if (!detail::jsonBool(response, "success", success) || !success) {
            if (!detail::jsonString(response, "message", message_) || message_.empty()) {
                message_ = "License check failed.";
            }
            return false;
        }

        detail::jsonString(response, "message", message_);
        detail::jsonString(response, "sessionToken", sessionToken_);
        detail::jsonString(response, "licenseKey", licenseKey_);
        if (licenseKey_.empty()) licenseKey_ = key;
        detail::jsonString(response, "product", product_);
        detail::jsonString(response, "plan", plan_);
        detail::jsonString(response, "expiresAt", expiresAt_);
        detail::jsonString(response, "hwid", hwid_);
        if (hwid_.empty()) hwid_ = hwid;
        if (!detail::jsonNumber(response, "daysLeft", daysLeft_)) daysLeft_ = -1;

        if (sessionToken_.empty()) {
            message_ = "Unexpected response from the license server.";
            return false;
        }
        if (message_.empty()) message_ = "License valid.";
        valid_ = true;
        return true;
    }

    // Call while the cheat runs. Returns false when the key is revoked, expired,
    // reset to another device, or the session ended.
    bool check() {
        if (sessionToken_.empty()) {
            message_ = "Not logged in.";
            valid_ = false;
            return false;
        }

        const std::string body = "{\"sessionToken\":\"" + detail::jsonEscape(sessionToken_) + "\",\"hwid\":\"" +
                                 detail::jsonEscape(hwid_) + "\"}";
        std::string error;
        const std::string response = detail::httpPost(apiBase_ + "/api/auth/check", body, httpStatus_, error);
        if (response.empty()) {
            message_ = error.empty() ? "The license server did not respond." : error;
            valid_ = false;
            return false;
        }

        bool success = false;
        bool valid = false;
        if (!detail::jsonBool(response, "success", success) || !success || !detail::jsonBool(response, "valid", valid) ||
            !valid) {
            if (!detail::jsonString(response, "message", message_) || message_.empty()) {
                message_ = "License check failed.";
            }
            valid_ = false;
            return false;
        }

        detail::jsonString(response, "message", message_);
        if (message_.empty()) message_ = "License valid.";
        detail::jsonString(response, "product", product_);
        detail::jsonString(response, "plan", plan_);
        detail::jsonString(response, "expiresAt", expiresAt_);
        if (!detail::jsonNumber(response, "daysLeft", daysLeft_)) daysLeft_ = -1;
        valid_ = true;
        return true;
    }

    // End the session on the server (optional).
    void logout() {
        if (!sessionToken_.empty()) {
            int status = 0;
            std::string error;
            const std::string body = "{\"sessionToken\":\"" + detail::jsonEscape(sessionToken_) + "\"}";
            detail::httpPost(apiBase_ + "/api/auth/logout", body, status, error);
        }
        sessionToken_.clear();
        valid_ = false;
    }

    // Set the loader build version sent in heartbeats and version checks.
    void setVersion(const std::string& version) {
        loaderVersion_ = version.empty() ? "1.0.0" : version;
    }

    // Tell the store the loader is running (or report an error). The heartbeat
    // only sends after a successful login on this device. Never blocks a check.
    bool heartbeat(const std::string& state = "ok", const std::string& errorCode = "", const std::string& message = "") {
        if (licenseKey_.empty() || hwid_.empty() || productSlug_.empty() || sessionToken_.empty()) return false;
        const std::string body = "{\"key\":\"" + detail::jsonEscape(licenseKey_) + "\",\"hwid\":\"" +
                                 detail::jsonEscape(hwid_) + "\",\"product\":\"" + detail::jsonEscape(productSlug_) +
                                 "\",\"sessionToken\":\"" + detail::jsonEscape(sessionToken_) + "\",\"version\":\"" +
                                 detail::jsonEscape(loaderVersion_) + "\",\"state\":\"" + detail::jsonEscape(state) +
                                 "\",\"errorCode\":\"" + detail::jsonEscape(errorCode) + "\",\"message\":\"" +
                                 detail::jsonEscape(message) + "\"}";
        int status = 0;
        std::string error;
        const std::string response = detail::httpPost(apiBase_ + "/api/loader/heartbeat", body, status, error);
        if (response.empty()) return false;
        bool success = false;
        return detail::jsonBool(response, "success", success) && success;
    }

    // Ask the store for the latest loader version for this product.
    bool fetchLatestVersion(std::string& versionOut, std::string& notesOut, std::string& error) {
        versionOut.clear();
        notesOut.clear();
        error.clear();
        int status = 0;
        const std::string response =
            detail::httpGet(apiBase_ + "/api/loader/version?product=" + detail::urlEncode(productSlug_), status, error);
        if (response.empty()) {
            if (error.empty()) error = "The license server did not respond.";
            return false;
        }
        bool success = false;
        if (!detail::jsonBool(response, "success", success) || !success) {
            if (!detail::jsonString(response, "message", error) || error.empty()) {
                error = "Could not read the latest loader version.";
            }
            return false;
        }
        if (!detail::jsonString(response, "version", versionOut) || versionOut.empty()) {
            error = "The server did not return a loader version.";
            return false;
        }
        detail::jsonString(response, "notes", notesOut);
        latestVersion_ = versionOut;
        return true;
    }

    bool valid() const { return valid_; }
    int httpStatus() const { return httpStatus_; }
    const std::string& message() const { return message_; }
    const std::string& licenseKey() const { return licenseKey_; }
    const std::string& product() const { return product_; }
    const std::string& productSlug() const { return productSlug_; }
    const std::string& plan() const { return plan_; }
    const std::string& expiresAt() const { return expiresAt_; }
    long long daysLeft() const { return daysLeft_; } // -1 means lifetime / no expiry
    const std::string& hwid() const { return hwid_; }
    const std::string& sessionToken() const { return sessionToken_; }
    const std::string& loaderVersion() const { return loaderVersion_; }
    const std::string& latestVersion() const { return latestVersion_; }

private:
    std::string apiBase_;
    std::string productSlug_;
    std::string loaderVersion_ = "1.0.0";
    std::string latestVersion_;
    std::string sessionToken_;
    std::string licenseKey_;
    std::string product_;
    std::string plan_;
    std::string expiresAt_;
    std::string hwid_;
    std::string message_;
    long long daysLeft_ = -1;
    int httpStatus_ = 0;
    bool valid_ = false;
};

} // namespace extended
