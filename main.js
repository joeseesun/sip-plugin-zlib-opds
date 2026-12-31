// sip-plugin/v2.2 catalog plugin for heartleo/zlib OPDS 1.2 server (`zlib opds`).
// Runs inside Sip's Boa JS sandbox: ES5-style syntax only, no network except sip.http.fetch.

var DEFAULT_SERVER = "http://127.0.0.1:8080";

function settingsOf(ctx) {
  return (ctx && ctx.settings) || {};
}

function trimSlash(url) {
  return String(url || "").trim().replace(/\/+$/, "");
}

function serverOf(settings) {
  var s = trimSlash(settings.serverUrl) || DEFAULT_SERVER;
  return s;
}

function authHeaders(settings) {
  var headers = {
    Accept: "application/atom+xml, application/opensearchdescription+xml, application/xml;q=0.9, */*;q=0.8",
  };
  var user = String(settings.username || "").trim();
  var pass = String(settings.password || "");
  if (user || pass) {
    headers.Authorization = "Basic " + sip.utils.base64Encode(user + ":" + pass);
  }
  return headers;
}

function decodeXml(s) {
  return String(s || "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&amp;/g, "&");
}

function stripTags(s) {
  return String(s || "").replace(/<[^>]+>/g, "");
}

function extractTag(xml, tag) {
  var re = new RegExp(
    "<(?:[a-z0-9_-]+:)?" + tag + "(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[a-z0-9_-]+:)?" + tag + ">",
    "i"
  );
  var m = String(xml || "").match(re);
  if (!m) return "";
  return decodeXml(stripTags(m[1]).trim());
}

function extractAllTags(xml, tag) {
  var out = [];
  var re = new RegExp(
    "<(?:[a-z0-9_-]+:)?" + tag + "(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[a-z0-9_-]+:)?" + tag + ">",
    "gi"
  );
  var m;
  while ((m = re.exec(String(xml || ""))) !== null) {
    var v = decodeXml(stripTags(m[1]).trim());
    if (v) out.push(v);
  }
  return out;
}

function attrOf(attrs, name) {
  var re = new RegExp(name + "\\s*=\\s*\"([^\"]*)\"", "i");
  var m = String(attrs || "").match(re);
  if (!m) {
    re = new RegExp(name + "\\s*=\\s*'([^']*)'", "i");
    m = String(attrs || "").match(re);
  }
  return m ? decodeXml(m[1]) : "";
}

function resolveUrl(base, href) {
  var h = String(href || "").trim();
  if (!h) return "";
  if (/^https?:\/\//i.test(h)) return h;
  var b = trimSlash(base);
  if (h.charAt(0) === "/") {
    var om = b.match(/^(https?:\/\/[^\/]+)/i);
    return (om ? om[1] : b) + h;
  }
  return b + "/" + h;
}

function parseLinks(block) {
  var links = [];
  var re = /<link\s+([^>]*?)\/?>/gi;
  var m;
  while ((m = re.exec(String(block || ""))) !== null) {
    var attrs = m[1];
    var href = attrOf(attrs, "href");
    if (!href) continue;
    links.push({
      href: href,
      rel: attrOf(attrs, "rel").toLowerCase(),
      type: attrOf(attrs, "type").toLowerCase(),
    });
  }
  return links;
}

function parseEntry(block, baseUrl) {
  var title = extractTag(block, "title") || "未命名";
  var authors = [];
  var authorBlocks = block.match(/<author(?:\s[^>]*)?>[\s\S]*?<\/author>/gi) || [];
  for (var i = 0; i < authorBlocks.length; i++) {
    var name = extractTag(authorBlocks[i], "name");
    if (name) authors.push(name);
  }
  var summary = extractTag(block, "summary");
  var content = extractTag(block, "content");
  var links = parseLinks(block);
  var downloadUrl = "";
  var mime = "";
  var coverUrl = "";
  var thumbUrl = "";
  var navUrl = "";
  for (var j = 0; j < links.length; j++) {
    var l = links[j];
    var abs = resolveUrl(baseUrl, l.href);
    if (l.rel.indexOf("opds-spec.org/acquisition") !== -1) {
      if (!downloadUrl || l.type.indexOf("epub") !== -1) {
        downloadUrl = abs;
        mime = l.type;
      }
    } else if (l.rel === "http://opds-spec.org/image") {
      coverUrl = abs;
    } else if (l.rel === "http://opds-spec.org/image/thumbnail") {
      thumbUrl = abs;
    } else if (!downloadUrl && !navUrl && l.type.indexOf("atom+xml") !== -1) {
      navUrl = abs;
    }
  }
  return {
    title: title,
    id: extractTag(block, "id"),
    authors: authors,
    summary: summary,
    content: content,
    language: extractTag(block, "language"),
    publisher: extractTag(block, "publisher"),
    year: extractTag(block, "issued"),
    coverUrl: coverUrl || thumbUrl,
    downloadUrl: downloadUrl,
    mime: mime,
    navUrl: navUrl,
  };
}

function parseFeed(xml, baseUrl) {
  var text = String(xml || "");
  var feedHead = text.split(/<entry[\s>]/i)[0] || text;
  var feedLinks = parseLinks(feedHead);
  var nextHref = "";
  var selfHref = "";
  for (var i = 0; i < feedLinks.length; i++) {
    if (feedLinks[i].rel === "next") nextHref = resolveUrl(baseUrl, feedLinks[i].href);
    if (feedLinks[i].rel === "self") selfHref = resolveUrl(baseUrl, feedLinks[i].href);
  }
  var entries = [];
  var entryRe = /<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/gi;
  var m;
  while ((m = entryRe.exec(text)) !== null) {
    entries.push(parseEntry(m[1], baseUrl));
  }
  return {
    title: extractTag(feedHead, "title"),
    entries: entries,
    nextHref: nextHref,
    selfHref: selfHref,
  };
}

function formatFromMime(mime, url) {
  var m = String(mime || "").toLowerCase();
  if (m.indexOf("epub") !== -1) return "epub";
  if (m.indexOf("pdf") !== -1) return "pdf";
  if (m.indexOf("mobipocket") !== -1 || m.indexOf("mobi") !== -1) return "mobi";
  if (m.indexOf("amazon") !== -1 || m.indexOf("azw") !== -1) return "azw3";
  if (m.indexOf("plain") !== -1) return "txt";
  if (m.indexOf("fictionbook") !== -1) return "fb2";
  if (m.indexOf("comicbook") !== -1) return "cbz";
  if (m.indexOf("rtf") !== -1) return "rtf";
  if (m.indexOf("djvu") !== -1) return "djvu";
  var u = String(url || "").split("?")[0].match(/\.([a-z0-9]{2,5})$/i);
  return u ? u[1].toLowerCase() : "epub";
}

var NAV_LOCALIZE = {
  "/recommended": { title: "推荐", summary: "Z-Library 为你的账号推荐的图书。" },
  "/popular": { title: "热门", summary: "当前最热门的图书。" },
  "/favorites": { title: "收藏", summary: "你收藏的图书。" },
  "/history": { title: "下载历史", summary: "这个账号之前下载过的图书。" },
};

var TITLE_LOCALIZE = {
  "Recommended": "推荐",
  "Most popular": "热门",
  "Favorites": "收藏",
  "Download history": "下载历史",
};

var LANG_LOCALIZE = {
  english: "英语",
  chinese: "中文",
  japanese: "日语",
  french: "法语",
  german: "德语",
  spanish: "西班牙语",
  russian: "俄语",
  turkish: "土耳其语",
  italian: "意大利语",
  portuguese: "葡萄牙语",
  korean: "韩语",
  arabic: "阿拉伯语",
  dutch: "荷兰语",
  polish: "波兰语",
  swedish: "瑞典语",
  greek: "希腊语",
  hindi: "印地语",
  vietnamese: "越南语",
  thai: "泰语",
  indonesian: "印尼语",
  ukrainian: "乌克兰语",
  czech: "捷克语",
  persian: "波斯语",
};

function urlPath(url) {
  var p = String(url || "").replace(/^https?:\/\/[^\/]+/i, "").split("?")[0];
  return p || "/";
}

function localizeNav(e) {
  var m = NAV_LOCALIZE[urlPath(e.navUrl)];
  if (!m) return { title: e.title, summary: e.summary };
  return { title: m.title, summary: m.summary };
}

function localizeFeedTitle(title) {
  var t = String(title || "");
  if (t.indexOf("Search: ") === 0) return "搜索：" + t.slice(8);
  return TITLE_LOCALIZE[t] || t;
}

function localizeLanguage(lang) {
  var key = String(lang || "").trim().toLowerCase();
  return LANG_LOCALIZE[key] || lang;
}

function localizeSummary(summary) {
  var s = String(summary || "");
  if (!s) return s;
  s = s.replace(/\brating\b/gi, "评分");
  for (var k in LANG_LOCALIZE) {
    if (Object.prototype.hasOwnProperty.call(LANG_LOCALIZE, k)) {
      s = s.replace(new RegExp("\\b" + k + "\\b", "gi"), LANG_LOCALIZE[k]);
    }
  }
  return s;
}

// The feed carries "publisher · year" so Sip's 书库搜索 rows (which only show
// publisher/size) keep the year visible; here the year has its own meta row.
function cleanPublisher(publisher, year) {
  var p = String(publisher || "").trim();
  var y = String(year || "").trim();
  if (!y || !p) return p;
  var suffix = " · " + y;
  if (p.length > suffix.length && p.slice(-suffix.length) === suffix) {
    return p.slice(0, -suffix.length).trim();
  }
  if (p === y) return "";
  return p;
}

function bookItem(e) {
  var format = formatFromMime(e.mime, e.downloadUrl);
  var lang = localizeLanguage(e.language);
  var metaLine = localizeSummary(e.content || "");
  var intro = String(e.summary || "").trim();
  var publisher = cleanPublisher(e.publisher, e.year);
  var meta = [];
  if (publisher) meta.push({ label: "出版社", value: publisher });
  if (e.year) meta.push({ label: "年份", value: e.year });
  if (lang) meta.push({ label: "语言", value: lang });
  if (format) meta.push({ label: "格式", value: String(format).toUpperCase() });
  return {
    id: e.downloadUrl,
    name: e.title,
    isFolder: false,
    format: format,
    author: e.authors.join(", "),
    description: intro,
    summary: intro,
    subtitle: metaLine,
    coverUrl: e.coverUrl,
    language: lang,
    year: e.year,
    meta: meta,
    downloadUrl: e.downloadUrl,
  };
}

function navItem(e) {
  var m = localizeNav(e);
  return {
    id: e.navUrl,
    name: m.title,
    isFolder: true,
    path: e.navUrl,
    description: m.summary,
  };
}

function entriesToItems(entries) {
  var items = [];
  for (var i = 0; i < entries.length; i++) {
    var e = entries[i];
    if (e.downloadUrl) items.push(bookItem(e));
    else if (e.navUrl) items.push(navItem(e));
  }
  return items;
}

function fetchFeed(ctx, url) {
  var settings = settingsOf(ctx);
  var res = sip.http.fetch({
    url: url,
    method: "GET",
    headers: authHeaders(settings),
  });
  if (res.status === 401) {
    throw new Error("AUTH_EXPIRED: OPDS 认证失败 (HTTP 401)，请检查用户名和密码");
  }
  if (res.status === 503) {
    throw new Error("UPSTREAM_ERROR: zlib 会话不可用，请在终端运行 zlib login");
  }
  if (!res.ok) {
    throw new Error("UPSTREAM_ERROR: 读取 OPDS 失败 (HTTP " + res.status + ")");
  }
  var body = String(res.body || "");
  if (body.indexOf("<feed") === -1) {
    throw new Error("UPSTREAM_ERROR: 返回内容不是 OPDS Atom 目录");
  }
  return parseFeed(body, url);
}

function targetUrl(ctx, path, cursor) {
  var server = serverOf(settingsOf(ctx));
  if (cursor && /^https?:\/\//i.test(String(cursor))) return String(cursor);
  var p = String(path || "/").trim() || "/";
  if (/^https?:\/\//i.test(p)) return p;
  if (p.charAt(0) !== "/") p = "/" + p;
  return server + p;
}

function testConnection(ctx) {
  var settings = settingsOf(ctx);
  if (!trimSlash(settings.serverUrl)) {
    throw new Error("NOT_CONFIGURED: 请先填写 OPDS 服务地址（默认 http://127.0.0.1:8080）");
  }
  var url = serverOf(settings) + "/";
  var feed = fetchFeed(ctx, url);
  var count = entriesToItems(feed.entries).length;
  return { ok: true, message: "zlib OPDS 连通（根目录 " + count + " 个入口）" };
}

function catalogList(ctx, input) {
  var path = (input && input.path) || "/";
  var cursor = (input && input.cursor) || "";
  var url = targetUrl(ctx, path, cursor);
  var feed = fetchFeed(ctx, url);
  var items = entriesToItems(feed.entries);
  var feedTitle = localizeFeedTitle(feed.title) || "Z-Library";
  var breadcrumbs;
  if (trimSlash(path) === "" || path === "/" || /^https?:\/\/[^\/]+\/?$/.test(String(path))) {
    breadcrumbs = [{ label: "Z-Library", path: "/" }];
  } else {
    breadcrumbs = [
      { label: "Z-Library", path: "/" },
      { label: feedTitle, path: url },
    ];
  }
  var out = {
    path: url,
    title: feedTitle,
    breadcrumbs: breadcrumbs,
    items: items,
    hasMore: Boolean(feed.nextHref),
  };
  if (feed.nextHref) out.nextCursor = feed.nextHref;
  return out;
}

function catalogSearch(ctx, input) {
  var query = String((input && input.query) || "").trim();
  if (!query) return catalogList(ctx, { path: "/" });
  var settings = settingsOf(ctx);
  var url = "";
  if (input && input.cursor && /^https?:\/\//i.test(String(input.cursor))) {
    url = String(input.cursor);
  } else {
    var page = Number((input && input.page) || 1);
    if (!(page >= 1)) page = 1;
    url = serverOf(settings) + "/search?q=" + encodeURIComponent(query);
    if (page > 1) url += "&page=" + page;
  }
  var feed = fetchFeed(ctx, url);
  var out = {
    path: "search:" + query,
    title: "搜索: " + query,
    breadcrumbs: [
      { label: "Z-Library", path: "/" },
      { label: "搜索: " + query, path: url },
    ],
    items: entriesToItems(feed.entries),
    hasMore: Boolean(feed.nextHref),
  };
  if (feed.nextHref) out.nextCursor = feed.nextHref;
  return out;
}

function safeFileName(name, ext) {
  var n = String(name || "book").replace(/[\\\/:*?"<>|\r\n\t]+/g, " ").trim();
  if (!n) n = "book";
  if (n.length > 120) n = n.slice(0, 120).trim();
  var lower = n.toLowerCase();
  var suffix = "." + ext;
  if (ext && lower.slice(-suffix.length) !== suffix) n += suffix;
  return n;
}

function catalogResolveDownload(ctx, input) {
  var settings = settingsOf(ctx);
  var id = String((input && input.id) || "").trim();
  if (!id) throw new Error("NOT_CONFIGURED: 缺少下载地址");
  var url = resolveUrl(serverOf(settings), id);
  var ext = formatFromMime("", url);
  var name = (input && input.name) || "book";
  return {
    url: url,
    headers: authHeaders(settings),
    fileName: safeFileName(name, ext),
  };
}

globalThis.plugin = {
  testConnection: testConnection,
  catalogList: catalogList,
  catalogSearch: catalogSearch,
  catalogResolveDownload: catalogResolveDownload,
};
