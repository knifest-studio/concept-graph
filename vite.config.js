import { defineConfig, loadEnv } from 'vite';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Analytics sessions name the build they ran (session_start reads this meta), so an error can be tied to a deploy.
// The short commit, marked -dirty for uncommitted changes; a source package without Git uses its version and build time.
const root = fileURLToPath(new URL('.', import.meta.url));
export function buildVersion() {
  if (existsSync(new URL('.git', import.meta.url))) {
    try { return execFileSync('git', ['describe', '--always', '--dirty', '--abbrev=7', '--exclude=*'], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch {}
  }
  return `${JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8')).version}+${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}`;
}
// Capture once: fallback builds include a timestamp, which must match in both files.
const builtVersion = buildVersion();
const version = { name: 'concept-graph-version', apply: 'build',
  transformIndexHtml: () => [{ tag: 'meta', attrs: { name: 'concept-graph-version', content: builtVersion }, injectTo: 'head' }],
  generateBundle() {
    // Deployed clients already ignore a null version. Keep the actual build ID for diagnostics.
    const manifest = process.env.CONCEPT_GRAPH_QUIET_RELEASE === '1' ? { version:null, build:builtVersion } : { version:builtVersion };
    this.emitFile({ type:'asset', fileName:'version.json', source:JSON.stringify(manifest) });
  }
};
// The decoders three's loaders and the model viewer fetch at run time (src/model-assets.mjs) come from the installed
// three package under fixed names, so no third party serves code that runs on the site's origin.
const decoders = { draco: ['draco/gltf', ['draco_wasm_wrapper.js', 'draco_decoder.wasm']], basis: ['basis', ['basis_transcoder.js', 'basis_transcoder.wasm']] };
const decoderFile = (folder, name) => readFileSync(new URL(`node_modules/three/examples/jsm/libs/${folder}/${name}`, import.meta.url));
const decoderFiles = { name: 'concept-graph-decoders',
  generateBundle() { for (const [target, [folder, names]] of Object.entries(decoders)) for (const name of names) this.emitFile({ type: 'asset', fileName: `static/${target}/${name}`, source: decoderFile(folder, name) }); },
  configureServer(server) {
    server.middlewares.use('/static/', (request, response, next) => {
      const [, target, name] = /^\/(\w+)\/([\w.]+)(?:\?.*)?$/.exec(request.url) || [];
      if (!decoders[target]?.[1].includes(name)) return next();
      response.setHeader('Content-Type', name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
      response.end(decoderFile(decoders[target][0], name));
    });
  }
};
export default defineConfig(({ mode }) => ({
  plugins: [version, decoderFiles],
  build: {
    assetsDir: 'static',
    // Vite emits assets from dynamic imports even if Rollup later drops the importing code.
    rollupOptions: loadEnv(mode, root, 'VITE_').VITE_CONCEPT_GRAPH_CLOUD === '1'
      ? { input: ['index.html', 'pose-frame.html'] }
      : { external: ['./PoseEditor.jsx', './preprocess-image.mjs'] },
  },
}));
