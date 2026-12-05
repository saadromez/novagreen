const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const monorepoRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

// Watch specific workspace folders rather than drive root (safe on subst drives & monorepos)
config.watchFolders = [
  path.resolve(monorepoRoot, 'packages', 'shared'),
  path.resolve(monorepoRoot, 'node_modules'),
];

config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(monorepoRoot, 'node_modules'),
];

config.resolver.extraNodeModules = {
  '@novagreen/shared': path.resolve(monorepoRoot, 'packages', 'shared', 'src'),
  react: path.resolve(projectRoot, 'node_modules', 'react'),
};

// Force hoisted packages (react-native, expo, lucide-react-native) to use Mobile's React 18 instead of root React 19
const mobileOrigin = path.resolve(projectRoot, 'index.js');
const defaultResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === 'react' || moduleName.startsWith('react/')) {
    const mobileCtx = { ...context, originModulePath: mobileOrigin };
    if (defaultResolveRequest) {
      return defaultResolveRequest(mobileCtx, moduleName, platform);
    }
    return mobileCtx.resolveRequest(mobileCtx, moduleName, platform);
  }
  if (defaultResolveRequest) {
    return defaultResolveRequest(context, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

config.resolver.disableHierarchicalLookup = false;

module.exports = config;
