// Makes the installers. Signed builds need your own Apple Developer ID (CSC_NAME or CSC_LINK) and, on Windows, a code-signing certificate.
const signed = !!(process.env.CSC_NAME || process.env.CSC_LINK)
const other = { darwin: ['win32', 'linux'], win32: ['darwin', 'linux'], linux: ['darwin', 'win32'] }[process.platform]
/** @type {import('electron-builder').Configuration} */
module.exports = {
  appId: 'app.asistoo.desktop',
  productName: 'Asistoo',
  copyright: 'All rights reserved',
  directories: { output: 'dist', buildResources: 'build' },
  files: [
    'out/**', 'package.json',
    // Source code, and native parts for other systems, are not needed to run.
    '!**/node_modules/better-sqlite3-multiple-ciphers/{deps,src,build,binding.gyp}',
    ...other.map((p) => `!**/node_modules/better-sqlite3-multiple-ciphers/prebuilds/${p}*`),
    '!**/node_modules/@fugood/whisper.node/{src,whisper.cpp,scripts,CMakeLists.txt}', '!**/node_modules/@fugood/node-whisper-wasm*/**'
  ],
  // The speech engine loads its own libraries from the folder it is in.
  asarUnpack: ['**/*.node', '**/node_modules/sherpa-onnx-*/**'],
  // The native parts come ready-made, so nothing is compiled here.
  npmRebuild: false,
  publish: null,
  electronFuses: {
    runAsNode: false, enableNodeOptionsEnvironmentVariable: false, enableNodeCliInspectArguments: false,
    enableEmbeddedAsarIntegrityValidation: true, onlyLoadAppFromAsar: true
  },
  mac: {
    category: 'public.app-category.productivity', target: ['dmg', 'zip'], artifactName: 'Asistoo-${version}-mac-${arch}.${ext}',
    // Without a certificate the app gets a signature that is only valid on the computer's own terms, and macOS asks before it opens the first time.
    ...(signed ? { hardenedRuntime: true, notarize: !!process.env.APPLE_TEAM_ID } : { identity: '-', hardenedRuntime: false, notarize: false }),
    entitlements: 'build/entitlements.mac.plist', entitlementsInherit: 'build/entitlements.mac.plist',
    extendInfo: {
      NSMicrophoneUsageDescription: 'Asistoo listens while the talk window is open, and for its name if you turn that on. Nothing is recorded, and your speech is turned into text on this Mac.',
      NSAppleEventsUsageDescription: 'Asistoo quits an app or changes the volume when you ask it to.'
    }
  },
  win: { target: ['nsis'], artifactName: 'Asistoo-${version}-windows-${arch}.${ext}' },
  nsis: { oneClick: false, allowToChangeInstallationDirectory: true, deleteAppDataOnUninstall: false },
  linux: { target: ['AppImage', 'deb'], category: 'Office', artifactName: 'Asistoo-${version}-linux-${arch}.${ext}' }
}
