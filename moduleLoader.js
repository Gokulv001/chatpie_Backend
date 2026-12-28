const fs = require('fs');
const path = require('path');

/**
 * Module Loader - Automatically loads all modules from the Modules folder.
 * Each module folder should have an index.js exporting:
 *   { basePath: '/api/...', routes: expressRouter, middlewares?: [] }
 */
const loadModules = (app) => {
  const modulesPath = path.join(__dirname, 'Modules');

  if (!fs.existsSync(modulesPath)) {
    console.warn('[ModuleLoader] Modules directory not found. Creating...');
    fs.mkdirSync(modulesPath, { recursive: true });
    return;
  }

  const loadedIndexes = new Set();
  let loadedRoutesCount = 0;

  const scanFolders = (currentPath) => {
    const items = fs.readdirSync(currentPath, { withFileTypes: true });

    items.forEach((item) => {
      if (!item.isDirectory()) return;

      const folderPath = path.join(currentPath, item.name);
      const indexPath = path.join(folderPath, 'index.js');

      if (fs.existsSync(indexPath)) {
        if (loadedIndexes.has(indexPath)) return;
        loadedIndexes.add(indexPath);

        try {
          const moduleExports = require(indexPath);

          if (moduleExports && moduleExports.routes) {
            const basePath =
              moduleExports.basePath || `/api/${item.name.toLowerCase()}`;
            const middlewares = Array.isArray(moduleExports.middlewares)
              ? moduleExports.middlewares
              : [];

            app.use(basePath, ...middlewares, moduleExports.routes);
            loadedRoutesCount++;
            console.log(`[ModuleLoader] Loaded module: ${item.name} -> ${basePath}`);
          } else {
            console.warn(
              `[ModuleLoader] Module ${item.name} does not export routes`
            );
          }
        } catch (error) {
          console.error(
            `[ModuleLoader] Failed to load module ${item.name} (${folderPath}):`,
            error.message
          );
        }
      }

      scanFolders(folderPath);
    });
  };

  scanFolders(modulesPath);

  console.log(
    `[ModuleLoader] Complete. ${loadedIndexes.size} index file(s) found, ${loadedRoutesCount} route(s) registered.`
  );
};

module.exports = loadModules;
