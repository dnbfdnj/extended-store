// Extended Loader - C++ example
//
// 1. Keep this file and extended_auth.hpp in the same folder.
// 2. Open "x64 Native Tools Command Prompt for VS" in that folder.
// 3. Build: cl /std:c++17 /EHsc main.cpp winhttp.lib
// 4. Run main.exe and paste a license key from an Extended order page.
//
// Keys are checked by your own store:
//   POST https://extended-store.netlify.app/api/auth/login
//   POST https://extended-store.netlify.app/api/auth/check
//   POST https://extended-store.netlify.app/api/loader/heartbeat
//   GET  https://extended-store.netlify.app/api/loader/version?product=<slug>
// A key only works for the product it was bought for. Product slugs:
//   fortnite-external, rust-external, minecraft-external, roblox-loader
// An All-Access Pass key works for any of the four slugs.
// A key locks to the first PC that logs in. Staff can reset the device in
// Admin -> Keys. Change the API URL or product slug below if needed.

#include "extended_auth.hpp"

#include <cstdlib>
#include <iostream>
#include <string>

// Bump this string when you ship a new loader build. The store shows it in
// /api/loader/version so old builds can tell users an update is ready.
constexpr char kLoaderVersion[] = "1.0.0";

// CHANGE THIS FUNCTION: put your cheat / loader code here.
// It runs only after the license key is checked and valid.
// Return true when the cheat started, or false if injection failed.
static bool open_cheat(const extended::Auth& auth) {
    std::cout << "\n[+] License valid. Opening cheat...\n";
    std::cout << "    Product : " << auth.product() << "\n";
    std::cout << "    Plan    : " << auth.plan() << "\n";
    if (auth.daysLeft() < 0) {
        std::cout << "    Expires : Never\n";
    } else {
        std::cout << "    Expires : " << auth.expiresAt() << " (" << auth.daysLeft() << " days left)\n";
    }

    // TODO: replace this with your own code. Examples:
    //   system("start \"\" \"C:\\Extended\\cheat.exe\"");
    //   LoadLibraryA("C:\\Extended\\cheat.dll");  // then call your exported menu function
    //   OpenYourMenu(auth.licenseKey());
    // If your menu blocks here, that is fine: the guard thread keeps checking.
    return true;
}

// Runs in the background. A failed check closes the loader.
static DWORD WINAPI license_guard_thread(LPVOID param) {
    extended::Auth* auth = static_cast<extended::Auth*>(param);
    for (;;) {
        Sleep(5 * 60 * 1000);
        if (!auth->check()) {
            std::cout << "\n[-] License check failed: " << auth->message() << "\n";
            // TODO: stop your cheat here (unload the DLL / close your menu) before exit.
            std::exit(1);
        }
        auth->heartbeat("ok");
    }
    return 0;
}

static bool start_license_guard(extended::Auth& auth) {
    HANDLE thread = CreateThread(nullptr, 0, license_guard_thread, &auth, 0, nullptr);
    if (!thread) return false;
    CloseHandle(thread);
    return true;
}

int main() {
    SetConsoleTitleA("Extended Loader");

    const std::string apiBase = "https://extended-store.netlify.app";
    const std::string productSlug = "fortnite-external"; // change for your product
    extended::Auth auth(apiBase, productSlug);
    auth.setVersion(kLoaderVersion);

    std::cout << "=====================================\n";
    std::cout << "  EXTENDED LOADER\n";
    std::cout << "=====================================\n";
    std::cout << "License key: ";

    std::string key;
    std::getline(std::cin, key);

    if (!auth.login(key)) {
        std::cout << "\n[-] " << auth.message() << "\n";
        if (auth.httpStatus() == 409) {
            std::cout << "    This key is locked to another PC. Ask staff to reset your device.\n";
        }
        std::cout << "\nPress Enter to close...";
        std::getline(std::cin, key);
        return 1;
    }

    auth.heartbeat("ok");

    std::string latestVersion;
    std::string versionNotes;
    std::string versionError;
    if (auth.fetchLatestVersion(latestVersion, versionNotes, versionError) && latestVersion != kLoaderVersion) {
        std::cout << "    Update  : v" << latestVersion << " is available (you have v" << kLoaderVersion
                  << "). Download it from your order page.\n";
        if (!versionNotes.empty()) std::cout << "    Notes   : " << versionNotes << "\n";
    }

    if (!start_license_guard(auth)) {
        std::cout << "\n[-] Could not start the license guard.\n";
        return 1;
    }

    const bool started = open_cheat(auth);
    if (!started) {
        auth.heartbeat("inject_failed", "inject_failed", "open_cheat returned false");
    }

    // If open_cheat() returns, keep the loader alive so the guard thread keeps running.
    for (;;) {
        Sleep(60 * 1000);
    }
}
