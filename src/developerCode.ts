// Generates ready-to-paste C++ loader code for a license key.
// The matching header lives at public/developer/extended_auth.hpp.
export function quickLoaderSnippet(apiBase: string, licenseKey: string, productSlug: string): string {
  const base = (apiBase || 'https://extended-store.netlify.app').replace(/\/+$/, '');
  const key = licenseKey || 'EXTD-XXXX-XXXX-XXXX-XXXX';
  const product = (productSlug || 'unknown-product').trim().toLowerCase();
  return `// Extended loader - C++ code for this license key (${product})
// 1. Download extended_auth.hpp from ${base}/developer/extended_auth.hpp
// 2. Save this file as main.cpp in the same folder
// 3. Build: cl /std:c++17 /EHsc main.cpp winhttp.lib
#include "extended_auth.hpp"
#include <cstdlib>
#include <iostream>

// Replace this function with your cheat code. It runs only when the key is valid.
static void open_cheat(const extended::Auth& auth) {
    std::cout << "[+] Key valid. Opening " << auth.product() << "...\\n";
    // Example: system("start cheat.exe");
    // If your menu blocks here, that is fine: the guard thread keeps checking the key.
}

// Checks the key while the cheat runs. A failed check closes the loader.
static DWORD WINAPI license_guard_thread(LPVOID param) {
    extended::Auth* auth = static_cast<extended::Auth*>(param);
    for (;;) {
        Sleep(5 * 60 * 1000);
        if (!auth->check()) {
            std::cout << "\\n[-] " << auth->message() << "\\n";
            // TODO: stop your cheat here before exit if needed.
            std::exit(1);
        }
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
    extended::Auth auth("${base}", "${product}");
    std::string key = "${key}";

    if (!auth.login(key)) {
        std::cout << "[-] " << auth.message() << "\\n";
        if (auth.httpStatus() == 409) {
            std::cout << "    This key is locked to another PC. Ask staff to reset your device.\\n";
        }
        system("pause");
        return 1;
    }

    if (!start_license_guard(auth)) {
        std::cout << "[-] Could not start the license guard.\\n";
        return 1;
    }
    open_cheat(auth);

    // Keep the loader open so the guard thread stays alive.
    for (;;) Sleep(60 * 1000);
}
`;
}
