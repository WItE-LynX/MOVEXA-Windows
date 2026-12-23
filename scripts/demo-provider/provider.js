// MOVEXA-Windows demo provider (movexa-js contract).
// Local development fixture only — never bundled with the app and not part of
// any provider manifest. It returns two public sample streams so the built-in
// player, playback proxy and capture harness can be exercised without live
// scraping sites.
//
// Install into an isolated data dir with:
//   node scripts/install-demo-provider.mjs <dataDir>

var DEMO_HLS = 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8';
var DEMO_HLS_ALT = 'https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8';
var DEMO_MP4 = 'https://vjs.zencdn.net/v/oceans.mp4';
var DEMO_VTT = 'https://loremfile.dev/vtt/sample.vtt';

var DEMO_ITEMS = [
  {
    title: 'Lynx Demo: HLS Stream',
    url: 'demo://hls',
    type: 'anime',
    description: 'Adaptive HLS stream used to test the playback proxy, HLS.js and the player overlay.'
  },
  {
    title: 'Lynx Demo: Direct MP4',
    url: 'demo://mp4',
    type: 'movie',
    description: 'Progressive MP4 used to test range requests through the playback proxy.'
  }
];

function _demoItem(item) {
  return { title: item.title, url: item.url, cover: '', type: item.type };
}

function getInfo() {
  return {
    name: 'Lynx Demo',
    lang: 'en',
    baseUrl: 'https://example.invalid',
    logo: '',
    type: 'anime',
    version: '1.0.0'
  };
}

function getHome(opts) {
  return Promise.resolve([
    { id: 'demo', title: 'Lynx Demo', items: DEMO_ITEMS.map(_demoItem) }
  ]);
}

function popular(opts) {
  return Promise.resolve(DEMO_ITEMS.map(_demoItem));
}

function search(query, page, opts) {
  var q = String(query || '').toLowerCase();
  var out = [];
  for (var i = 0; i < DEMO_ITEMS.length; i++) {
    if (_demoItem(DEMO_ITEMS[i]).title.toLowerCase().indexOf(q) >= 0) out.push(_demoItem(DEMO_ITEMS[i]));
  }
  return Promise.resolve(out);
}

function getDetail(url, opts) {
  var item = DEMO_ITEMS[1];
  for (var i = 0; i < DEMO_ITEMS.length; i++) {
    if (DEMO_ITEMS[i].url === url) item = DEMO_ITEMS[i];
  }
  return Promise.resolve({
    title: item.title,
    url: item.url,
    cover: '',
    description: item.description,
    year: 2026,
    type: item.type,
    episodes: [
      { title: 'Episode 1', number: 1, url: item.url + '#ep1' },
      { title: 'Episode 2', number: 2, url: item.url + '#ep2' }
    ]
  });
}

function getEpisodes(url, opts) {
  return getDetail(url, opts).then(function (d) { return d.episodes; });
}

function getVideoSources(episodeData, fast) {
  var data = String(episodeData || '');
  if (data.indexOf('demo://mp4') === 0) {
    return Promise.resolve({
      sources: [
        {
          url: DEMO_MP4,
          quality: '720p',
          name: 'Lynx Demo',
          isM3u8: false,
          type: 'mp4'
        }
      ],
      subtitles: [{ url: DEMO_VTT, lang: 'English' }]
    });
  }
  return Promise.resolve({
    sources: [
      {
        url: DEMO_HLS,
        quality: '720p',
        name: 'Lynx Demo',
        isM3u8: true,
        type: 'hls'
      },
      {
        url: DEMO_HLS_ALT,
        quality: 'Auto',
        name: 'Lynx Demo',
        isM3u8: true,
        type: 'hls'
      }
    ],
    subtitles: [{ url: DEMO_VTT, lang: 'English' }]
  });
}
