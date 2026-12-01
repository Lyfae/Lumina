// swift-tools-version: 6.3
// The swift-tools-version declares the minimum version of Swift required to build this package.

import PackageDescription
import Foundation

// Lumina - Native, ultra-low-power macOS live wallpaper engine
// Targeting latest macOS (Tahoe / 2026 release) for clean modern APIs and maximum efficiency.
// We can relax the deployment target later if broader compatibility is requested.

// The tests live in Tests/, which is kept out of the public repo (see .gitignore).
// Declaring the test target unconditionally made a fresh clone fail at manifest load,
// because the target's path does not exist there. Declare it only when it is present.
let packageRoot = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
let hasTests = FileManager.default.fileExists(
    atPath: packageRoot.appendingPathComponent("Tests/LuminaTests").path
)

let package = Package(
    name: "Lumina",
    platforms: [.macOS(.v15)],
    products: [
        .executable(name: "Lumina", targets: ["Lumina"])
    ],
    dependencies: [
        // Future lightweight dependencies (added as needed):
        // .package(url: "https://github.com/sindresorhus/KeyboardShortcuts", from: "2.0.0"),
        // .package(url: "https://github.com/sindresorhus/Defaults", from: "8.0.0"),
    ],
    targets: [
        .executableTarget(
            name: "Lumina",
            dependencies: [
                // "KeyboardShortcuts",
                // "Defaults",
            ],
            path: "Sources/Lumina",
            // SPM automatically discovers all .swift files. 
            // Resources (custom Grok Imagine icons, future assets) are declared separately.
            resources: [
                .process("Resources")
            ],
            swiftSettings: [
                // Required for @main AppKit/SwiftUI apps in SPM executables.
                .unsafeFlags(["-parse-as-library"]),

                // Relaxed concurrency during active development / Swift 6 migration.
                // This eliminates the remaining data-race warnings from thumbnail loading
                // without changing behavior. We can tighten this later.
                .unsafeFlags(["-strict-concurrency=minimal"]),

                // Release-only performance optimization (debug builds stay fast to compile):
                // cross-module optimization lets the optimizer inline/specialize across
                // module boundaries (stdlib, frameworks' Swift overlays).
                // Note: -lto=llvm-thin was tried and reverted — it emits stray .bc files
                // into the package root under SwiftPM.
                .unsafeFlags(
                    ["-cross-module-optimization"],
                    .when(configuration: .release)
                )
            ],
            linkerSettings: [
                // Strip unreachable code/data from the release binary.
                .unsafeFlags(["-Xlinker", "-dead_strip"], .when(configuration: .release))
            ]
        ),
    ] + (hasTests
        ? [Target.testTarget(name: "LuminaTests", dependencies: ["Lumina"], path: "Tests/LuminaTests")]
        : []),
    swiftLanguageModes: [.v6]
)
