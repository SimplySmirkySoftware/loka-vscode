// The release manifest in this emsdk revision knows the tested SDK version.
export const sdkVersion = '7.0.0';
export const emsdkCommit = '1693ce7359fc9694f198694f902a2cc061239b86';
export type PlatformInstall = Readonly<{mib: number; python?: Readonly<{file: string; sha256: string}>}>;
const bootstrap = (file: string, sha256: string) => Object.freeze({file, sha256});
export const platforms: Readonly<Record<string, PlatformInstall | undefined>> = Object.freeze({
  'win32-x64': Object.freeze({mib: 778, python: bootstrap('python-3.13.3-0-win-amd64.zip',
    '6fe7a540c6b8b185780467cf7495e884ee62316ec4abb19e1c735b8a77c62465')}),
  'darwin-arm64': Object.freeze({mib: 372, python: bootstrap('python-3.13.3-0-macos-arm64.tar.gz',
    '2b0899d7ade9463b0c909ef23aeea27546a4f412637998d817a49718bc2bac19')}),
  'darwin-x64': Object.freeze({mib: 364, python: bootstrap('python-3.13.3-0-macos-x86_64.tar.gz',
    'd3f30e1b78354d6f74fae951175dc2bd22b386aafeab13edd6ac7c9613b0d33c')}),
  'linux-x64': Object.freeze({mib: 338}),
  'linux-arm64': Object.freeze({mib: 320}),
});
