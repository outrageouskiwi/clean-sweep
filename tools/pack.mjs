import { packager } from '@electron/packager';
for (const arch of ['arm64','x64']) console.log(await packager({ dir:'/tmp/app', out:'/tmp/pk/out', overwrite:true, platform:'darwin', arch, electronVersion:'45.8.3', electronZipDir:'/tmp/dl', asar:false, prune:false,
 name:'Clean Sweep', appBundleId:'io.github.outrageouskiwi.cleansweep', appVersion:'1.2.3', icon:'/tmp/build/icon.icns', appCategoryType:'public.app-category.video',
 extendInfo:{ NSLocalNetworkUsageDescription:'Clean Sweep reads the recordings list on your HDHomeRun and downloads the ones you pick.' } }));
