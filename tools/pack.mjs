// Packages the app for Windows and Mac. Electron downloads in /tmp/dl, icons in /tmp/build. The windows folder is left out of the Mac app.
import { packager } from '@electron/packager';
const all = { dir: '/tmp/app', out: '/tmp/pk/out', overwrite: true, electronVersion: '45.8.3', electronZipDir: '/tmp/dl', asar: false, prune: false, name: 'Clean Sweep', appVersion: '1.4.1' };
const cache = /\/__pycache__($|\/)/;
const ignore = { win32: [cache, /^\/tools($|\/)/, /^\/bin\/cleansweep$/], darwin: [cache, /^\/tools($|\/)/, /^\/windows($|\/)/, /^\/licenses\/windows($|\/)/, /^\/bin\/cleansweep\.cmd$/] };
for (const [platform, arch] of [['win32', 'x64'], ['darwin', 'arm64'], ['darwin', 'x64']]) console.log(await packager({ ...all, platform, arch, ignore: ignore[platform],
  ...(platform === 'win32' ? { icon: '/tmp/build/icon.ico', win32metadata: { ProductName: 'Clean Sweep', FileDescription: 'Clean Sweep', CompanyName: 'outrageouskiwi' } }
    : { appBundleId: 'io.github.outrageouskiwi.cleansweep', icon: '/tmp/app/tools/icon.icns', appCategoryType: 'public.app-category.video',
      extendInfo: { NSLocalNetworkUsageDescription: 'Clean Sweep reads the recordings list on your HDHomeRun and downloads the ones you pick.' } }) }));
