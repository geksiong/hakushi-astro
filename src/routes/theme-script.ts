import config from 'virtual:hakushi/config';
import { createThemeInitScript } from '../lib/theme-init.mjs';

export const prerender = true;

/** The theme script, served at `config.themeScript`, whose name holds a hash of its content. */
export function GET() {
	return new Response(createThemeInitScript(config.theme), {
		headers: { 'Content-Type': 'text/javascript; charset=utf-8' },
	});
}
