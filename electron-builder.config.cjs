// Makes the installers. Signed builds need your own Apple Developer ID (CSC_NAME or CSC_LINK) and, on Windows, a code-signing certificate.
const signed = !!(process.env.CSC_NAME || process.env.CSC_LINK)
/** @type {import('electron-builder').Configuration} */
module.exports = {
  appId: 'app.asistoo.desktop',
  productName: 'Asistoo',
  copyright: 'Copyright © 2026 jubayer27 and contributors. AGPL-3.0',
  directories: { output: 'dist', buildResources: 'build' },
  files: [
    'out/**', 'package.json', 'LICENSE',
    // Source code, and native parts for other systems, are not needed to run.
    '!**/node_modules/better-sqlite3-multiple-ciphers/{deps,src,build,binding.gyp}',
    '!**/node_modules/better-sqlite3-multiple-ciphers/prebuilds/!(${platform}-${arch}).node',
    '!**/node_modules/@fugood/whisper.node/{src,whisper.cpp,scripts,CMakeLists.txt}', '!**/node_modules/@fugood/node-whisper-wasm*/**'
  ],
  // The speech engine loads its own libraries from the folder it is in.
  asarUnpack: ['**/*.node', '**/node_modules/sherpa-onnx-*/**'],
  // Chromium brings menus in 50 languages. The app itself is in English, and spelling in Bangla is useful.
  electronLanguages: ['en', 'en_GB', 'en-US', 'en-GB', 'bn'],
  // The native parts come ready-made, so nothing is compiled here.
  npmRebuild: false,
  publish: null,
  electronFuses: {
    runAsNode: false, enableNodeOptionsEnvironmentVariable: false, enableNodeCliInspectArguments: false,
    enableEmbeddedAsarIntegrityValidation: true, onlyLoadAppFromAsar: true
  },
  mac: {
    // The helper that clicks and types. It is signed together with the app.
    extraResources: [{ from: 'native/build/hands', to: 'hands' }],
    category: 'public.app-category.productivity', target: ['dmg', 'zip'], artifactName: 'Asistoo-${version}-mac-${arch}.${ext}',
    // Without a certificate the app gets a signature that is only valid on the computer's own terms, and macOS asks before it opens the first time.
    ...(signed ? { hardenedRuntime: true, notarize: !!process.env.APPLE_TEAM_ID } : { identity: '-', hardenedRuntime: false, notarize: false }),
    entitlements: 'build/entitlements.mac.plist', entitlementsInherit: 'build/entitlements.mac.plist',
    extendInfo: {
      NSMicrophoneUsageDescription: 'Asistoo listens while the talk window is open, and for its name if you turn that on, and to a meeting when you ask it to write one down. Speech is turned into text on this Mac and the sound is not kept.',
      NSAudioCaptureUsageDescription: 'When you ask Asistoo to write down a call, it hears the other people through the sound of this Mac. The sound is turned into text here and not kept.',
      NSRemindersUsageDescription: 'Asistoo keeps a list called Asistoo in Reminders, so that your tasks are on your iPhone too.',
      NSRemindersFullAccessUsageDescription: 'Asistoo keeps a list called Asistoo in Reminders, so that your tasks are on your iPhone too.',
      NSAppleEventsUsageDescription: 'Asistoo quits an app, changes the volume or works with the files you selected when you ask it to.'
    }
  },
  win: { target: ['nsis'], artifactName: 'Asistoo-${version}-windows-${arch}.${ext}' },
  nsis: { oneClick: false, allowToChangeInstallationDirectory: true, deleteAppDataOnUninstall: false },
  linux: { target: ['AppImage', 'deb'], category: 'Office', maintainer: 'jubayer27 <jubayer27@users.noreply.github.com>', artifactName: 'Asistoo-${version}-linux-${arch}.${ext}' }
}
