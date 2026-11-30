import config from './wrangler.json' with { type: 'json' };

const paths = new Set(config.routes.map(({ pattern }) => `/${pattern.slice('install.doctor/'.length, -1)}`));

export default {
  fetch(request, env) {
    const url = new URL(request.url);
    if (request.method !== 'GET' && request.method !== 'HEAD' || !paths.has(url.pathname)) {
      return fetch(request);
    }
    url.search = '';
    return env.ICONS.fetch(new Request(url, request));
  },
};
