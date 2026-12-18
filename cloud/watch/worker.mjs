// The watcher Worker: a Cron Trigger runs the check every minute (site-watch.mjs). It is a Worker of its own so that
// a broken site deploy or a failing Directory cannot take the check down with it; it has no address on the internet.
import { DurableObject } from 'cloudflare:workers';
import { SiteWatch } from './site-watch.mjs';

// One object remembers what the last checks found, so a run knows whether the owner was already told. It is written
// only when something changed. Messages go out through the site Worker's private Alerts entrypoint.
export class Watch extends DurableObject {
  async check(now = Date.now()) {
    const before = await this.ctx.storage.get('state');
    const watch = new SiteWatch({ site: this.env.SITE_URL, send: text => this.env.SITE_ALERTS.send(text), state: before });
    const state = await watch.check(now);
    if (JSON.stringify(state) !== JSON.stringify(before)) await this.ctx.storage.put('state', state);
    return state;
  }
}

export default {
  async scheduled(controller, env) {
    const state = await env.Watch.get(env.Watch.idFromName('site')).check();
    console.log(state.fails ? 'Site check failed:' : 'Site check passed:', JSON.stringify(state));
    if (!state.seen) console.error(`The site has never answered at ${env.SITE_URL}: check SITE_URL in cloud/watch/wrangler.jsonc.`);
  }
};
