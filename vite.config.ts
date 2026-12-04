import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig } from 'vite';
import electron from 'vite-plugin-electron/simple';

export default defineConfig({
	base: './',
	resolve: {
		alias: {
			'@': path.resolve(process.cwd(), 'src'),
			'@shared': path.resolve(process.cwd(), 'shared')
		}
	},
	plugins: [
		react(),
		electron({
			main: {
				entry: 'electron/main.ts',
				vite: {
					build: {
						rollupOptions: {
							external: ['original-fs']
						}
					}
				}
			},
			preload: {
				input: {
					preload: 'electron/preload.ts',
					browser: 'electron/browserPreload.ts'
				},
				vite: {
					build: {
						rollupOptions: {
							// Two independent preload entries: Rollup cannot inline dynamic imports
							// into more than one output file, and neither preload shares runtime code.
							output: { inlineDynamicImports: false }
						}
					}
				}
			}
		})
	],
	build: {
		outDir: 'dist',
		emptyOutDir: true,
		chunkSizeWarningLimit: 2000,
		rollupOptions: {
			input: {
				main: path.resolve(process.cwd(), 'index.html'),
				browser: path.resolve(process.cwd(), 'browser.html')
			}
		}
	},
	server: {
		port: 5177,
		strictPort: true
	}
});
