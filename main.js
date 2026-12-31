// sip-plugin/v2.2 declarative catalog plugin for heartleo/zlib OPDS 1.2 server (`zlib opds`).
// Runs inside Sip's Boa JS sandbox: ES5 syntax only, no network except sip.http.fetch.

var DEFAULT_SERVER = "http://127.0.0.1:8080";
var CACHE_TTL_MS = 3 * 60 * 1000;
var CACHE_KEYS = ["feed:/recommended", "feed:/popular"];

function settingsOf(ctx) {
  return (ctx && ctx.settings) || {};
}

function trimSlash(url) {
  return String(url || "").trim().replace(/\/+$/, "");
}

function serverOf(settings) {
  return trimSlash(settings.serverUrl) || DEFAULT_SERVER;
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

function codePointToString(cp) {
  if (!(cp > 0 && cp <= 0x10ffff)) return "";
  if (cp <= 0xffff) return String.fromCharCode(cp);
  cp -= 0x10000;
  return String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
}

function decodeXml(s) {
  var str = String(s || "");
  if (str.indexOf("&") === -1) return str;
  return str
    .replace(/&#x([0-9a-f]+);/gi, function (m, hex) {
      var cp = parseInt(hex, 16);
      return codePointToString(cp) || m;
    })
    .replace(/&#([0-9]+);/g, function (m, dec) {
      var cp = parseInt(dec, 10);
      return codePointToString(cp) || m;
    })
    .replace(/&nbsp;/gi, " ")
    .replace(/&mdash;/gi, "—")
    .replace(/&ndash;/gi, "–")
    .replace(/&hellip;/gi, "…")
    .replace(/&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&");
}

function stripTags(s) {
  return String(s || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function extractTag(xml, tag) {
  var re = new RegExp(
    "<(?:[a-z0-9_-]+:)?" + tag + "(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[a-z0-9_-]+:)?" + tag + ">",
    "i"
  );
  var m = String(xml || "").match(re);
  if (!m) return "";
  return decodeXml(stripTags(m[1]));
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
      title: attrOf(attrs, "title"),
      length: attrOf(attrs, "length"),
    });
  }
  return links;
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

function formatBytes(lenStr) {
  var n = parseInt(String(lenStr || ""), 10);
  if (!(n > 0)) return "";
  if (n >= 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + " MB";
  if (n >= 1024) return Math.round(n / 1024) + " KB";
  return n + " B";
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
  var altUrl = "";
  var acquisitions = [];
  var seenAcq = {};

  for (var j = 0; j < links.length; j++) {
    var l = links[j];
    var abs = resolveUrl(baseUrl, l.href);
    if (l.rel.indexOf("opds-spec.org/acquisition") !== -1) {
      var fmt = formatFromMime(l.type, abs);
      if (!seenAcq[abs]) {
        seenAcq[abs] = true;
        acquisitions.push({
          id: abs,
          label: fmt.toUpperCase(),
          format: fmt,
          size: formatBytes(l.length),
          url: abs,
        });
      }
      if (!downloadUrl || l.type.indexOf("epub") !== -1) {
        downloadUrl = abs;
        mime = l.type;
      }
    } else if (l.rel === "http://opds-spec.org/image") {
      coverUrl = abs;
    } else if (l.rel === "http://opds-spec.org/image/thumbnail") {
      thumbUrl = abs;
    } else if (l.rel === "alternate" && l.type.indexOf("html") !== -1) {
      altUrl = abs;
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
    acquisitions: acquisitions,
    mime: mime,
    navUrl: navUrl,
    altUrl: altUrl,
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

var NAV_LOCALIZE = {
  "/recommended": { title: "推荐", summary: "Z-Library 为你的账号精选推荐的图书。" },
  "/popular": { title: "热门", summary: "当前社区最受欢迎的图书榜单。" },
  "/favorites": { title: "收藏", summary: "你在 Z-Library 收藏的图书。" },
  "/history": { title: "下载历史", summary: "这个账号之前下载过的图书记录。" },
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

function canonicalLang(lang) {
  var raw = String(lang || "").trim().toLowerCase();
  if (!raw) return "";
  if (raw === "中文" || raw === "chinese" || raw === "zh" || raw === "zh-cn" || raw === "zh-tw") return "chinese";
  if (raw === "英语" || raw === "english" || raw === "en") return "english";
  if (raw === "日语" || raw === "japanese" || raw === "ja") return "japanese";
  return raw;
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

function extractRating(text) {
  var s = String(text || "");
  var m = s.match(/(?:rating|评分)\s*[:：]?\s*(\d(?:\.\d)?)\s*(?:\/\s*5(?:\.0)?)?/i);
  if (m) {
    var val = parseFloat(m[1]);
    if (val > 0 && val <= 5) return val.toFixed(1);
  }
  return "";
}

function extractFileSize(text) {
  var s = String(text || "");
  var m = s.match(/(\d+(?:\.\d+)?\s*(?:MB|KB|GB))/i);
  return m ? m[1].toUpperCase() : "";
}

// The feed carries "publisher · year" so Sip's search rows keep the year visible;
// here the year has its own meta row so we strip the duplicate suffix.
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

function extractYearNum(raw) {
  var m = String(raw || "").match(/\b(1[89]\d{2}|20\d{2})\b/);
  return m ? parseInt(m[1], 10) : 0;
}

function buildCopyCitation(title, authors, publisher, year, format) {
  var parts = [title];
  if (authors) parts.push("作者：" + authors);
  if (publisher) parts.push("出版社：" + publisher);
  if (year) parts.push("年份：" + year);
  if (format) parts.push("格式：" + String(format).toUpperCase());
  parts.push("来源：Z-Library OPDS");
  return parts.join("\n");
}

function bookItem(e) {
  var format = formatFromMime(e.mime, e.downloadUrl);
  var lang = localizeLanguage(e.language);
  var rawMetaLine = String(e.content || "");
  var metaLine = localizeSummary(rawMetaLine);
  var intro = String(e.summary || "").trim();
  var publisher = cleanPublisher(e.publisher, e.year);
  var yearNum = extractYearNum(e.year || rawMetaLine);
  var rating = extractRating(rawMetaLine);
  var sizeStr = extractFileSize(rawMetaLine);
  var authorsStr = e.authors.join(", ");

  var meta = [];
  if (authorsStr) meta.push({ label: "作者", value: authorsStr });
  if (publisher) meta.push({ label: "出版社", value: publisher });
  if (e.year) meta.push({ label: "年份", value: e.year });
  if (lang) meta.push({ label: "语言", value: lang });
  if (format) meta.push({ label: "格式", value: String(format).toUpperCase() });
  if (sizeStr) meta.push({ label: "大小", value: sizeStr });
  if (rating) meta.push({ label: "评分", value: rating + " / 5" });

  var tags = [];
  if (lang) tags.push(lang);
  if (publisher) tags.push(publisher);

  var variants = [];
  for (var i = 0; i < (e.acquisitions || []).length; i++) {
    var acq = e.acquisitions[i];
    variants.push({
      id: acq.id,
      label: acq.label,
      format: acq.format,
      size: acq.size || sizeStr,
    });
  }

  var actions = [];
  if (e.authors && e.authors.length > 0 && e.authors[0]) {
    actions.push({
      id: "search-author",
      label: "搜同作者",
      actionId: "search-author",
      payload: { author: e.authors[0] },
    });
  }
  actions.push({
    id: "copy-cite",
    label: "复制书目",
    copyText: buildCopyCitation(e.title, authorsStr, publisher, e.year, format),
  });

  var item = {
    id: e.downloadUrl,
    name: e.title,
    isFolder: false,
    format: format,
    author: authorsStr,
    description: intro,
    summary: intro,
    subtitle: metaLine,
    coverUrl: e.coverUrl,
    language: lang,
    tags: tags,
    stats: sizeStr,
    publishedAt: e.year || (yearNum ? String(yearNum) : ""),
    meta: meta,
    downloadUrl: e.downloadUrl,
    actions: actions,
  };
  if (yearNum) item.year = yearNum;
  if (rating) item.rating = rating;
  if (variants.length > 0) item.variants = variants;
  if (e.altUrl) item.webUrl = e.altUrl;
  return item;
}

function navItem(e, coverUrl) {
  var m = localizeNav(e);
  var out = {
    id: e.navUrl,
    name: m.title,
    isFolder: true,
    path: e.navUrl,
    description: m.summary,
  };
  if (coverUrl) out.coverUrl = coverUrl;
  return out;
}

function entriesToItems(entries, coverByPath) {
  var items = [];
  for (var i = 0; i < entries.length; i++) {
    var e = entries[i];
    if (e.downloadUrl) {
      items.push(bookItem(e));
    } else if (e.navUrl) {
      var p = urlPath(e.navUrl);
      items.push(navItem(e, coverByPath ? coverByPath[p] : ""));
    }
  }
  return items;
}

function readKvJson(key) {
  try {
    var raw = sip.kv.get(key);
    if (!raw) return null;
    var parsed = JSON.parse(raw);
    if (!parsed || !parsed.ts) return null;
    if (Date.now() - parsed.ts > CACHE_TTL_MS) return null;
    return parsed.data;
  } catch (err) {
    return null;
  }
}

function writeKvJson(key, data) {
  try {
    sip.kv.set(key, JSON.stringify({ ts: Date.now(), data: data }));
  } catch (err) {
    // Non-fatal cache write error
  }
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

function fetchCachedFeedBooks(ctx, path) {
  var key = "feed:" + path;
  var cached = readKvJson(key);
  if (cached && Array.isArray(cached)) return cached;
  try {
    var url = serverOf(settingsOf(ctx)) + path;
    var feed = fetchFeed(ctx, url);
    var books = [];
    for (var i = 0; i < feed.entries.length; i++) {
      if (feed.entries[i].downloadUrl) {
        books.push(bookItem(feed.entries[i]));
      }
    }
    writeKvJson(key, books);
    return books;
  } catch (err) {
    sip.log.warn("预取 " + path + " 失败：" + String(err));
    return [];
  }
}

function buildTabs(server) {
  return [
    { id: "overview", label: "总览", path: "/" },
    { id: "recommended", label: "推荐", path: server + "/recommended" },
    { id: "popular", label: "热门", path: server + "/popular" },
    { id: "favorites", label: "收藏", path: server + "/favorites" },
    { id: "history", label: "下载历史", path: server + "/history" },
  ];
}

function viewConfigOf(settings) {
  var layout = String(settings.defaultView || "bookshelf");
  if (layout !== "bookshelf" && layout !== "grid" && layout !== "list") {
    layout = "bookshelf";
  }
  return {
    layout: layout,
    coverAspect: "book",
    coverFit: "cover",
    cardStyle: "side-cover",
    searchPlaceholder: "搜索书名、作者、ISBN 或关键词…",
    primaryActionLabel: "加入书架",
    showUnimportedFilter: true,
  };
}

function applyFiltersAndSort(items, filters, sort, preferredLang) {
  var langFilter = (filters && filters.lang) || "all";
  var formatFilter = (filters && filters.format) || "all";
  var out = [];
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    if (it.isFolder) {
      out.push(it);
      continue;
    }
    if (langFilter !== "all" && canonicalLang(it.language) !== langFilter) {
      continue;
    }
    if (formatFilter !== "all" && String(it.format || "").toLowerCase() !== formatFilter) {
      continue;
    }
    out.push(it);
  }

  var pref = canonicalLang(preferredLang);
  if (sort === "year_desc") {
    out.sort(function (a, b) {
      return (Number(b.year) || 0) - (Number(a.year) || 0);
    });
  } else if (sort === "rating_desc") {
    out.sort(function (a, b) {
      return (parseFloat(b.rating) || 0) - (parseFloat(a.rating) || 0);
    });
  } else if (pref && pref !== "all") {
    out.sort(function (a, b) {
      var ap = canonicalLang(a.language) === pref ? 0 : 1;
      var bp = canonicalLang(b.language) === pref ? 0 : 1;
      return ap - bp;
    });
  }
  return out;
}

function buildFilterSpecs(items) {
  var hasZh = false;
  var hasEn = false;
  var hasEpub = false;
  var hasPdf = false;
  var hasMobi = false;
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    if (it.isFolder) continue;
    var cl = canonicalLang(it.language);
    if (cl === "chinese") hasZh = true;
    if (cl === "english") hasEn = true;
    var fm = String(it.format || "").toLowerCase();
    if (fm === "epub") hasEpub = true;
    if (fm === "pdf") hasPdf = true;
    if (fm === "mobi" || fm === "azw3") hasMobi = true;
  }
  var filters = [];
  if (hasZh || hasEn) {
    var langOpts = [{ value: "all", label: "全部" }];
    if (hasZh) langOpts.push({ value: "chinese", label: "中文" });
    if (hasEn) langOpts.push({ value: "english", label: "英语" });
    filters.push({ key: "lang", label: "语言", defaultValue: "all", options: langOpts });
  }
  var fmtOpts = [{ value: "all", label: "全部" }];
  if (hasEpub) fmtOpts.push({ value: "epub", label: "EPUB" });
  if (hasPdf) fmtOpts.push({ value: "pdf", label: "PDF" });
  if (hasMobi) fmtOpts.push({ value: "mobi", label: "MOBI" });
  if (fmtOpts.length > 2) {
    filters.push({ key: "format", label: "格式", defaultValue: "all", options: fmtOpts });
  }
  return filters;
}

function buildSortOptions() {
  return [
    { value: "default", label: "默认" },
    { value: "year_desc", label: "最新出版" },
    { value: "rating_desc", label: "评分最高" },
  ];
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

function firstCover(books) {
  for (var i = 0; i < books.length; i++) {
    if (books[i].coverUrl) return books[i].coverUrl;
  }
  return "";
}

function isRootPath(path) {
  var clean = trimSlash(path);
  return clean === "" || clean === "/" || /^https?:\/\/[^\/]+$/i.test(clean);
}

function catalogList(ctx, input) {
  var settings = settingsOf(ctx);
  var server = serverOf(settings);
  var path = (input && input.path) || "/";
  var cursor = (input && input.cursor) || "";
  var filters = (input && input.filters) || {};
  var sort = (input && input.sort) || "default";
  var url = targetUrl(ctx, path, cursor);
  var feed = fetchFeed(ctx, url);
  var root = !cursor && isRootPath(path);
  var view = viewConfigOf(settings);
  var tabs = buildTabs(server);

  if (root) {
    var showShelves = settings.showOverviewShelves !== false;
    var recBooks = showShelves ? fetchCachedFeedBooks(ctx, "/recommended") : [];
    var popBooks = showShelves ? fetchCachedFeedBooks(ctx, "/popular") : [];
    var coverByPath = {
      "/recommended": firstCover(recBooks),
      "/popular": firstCover(popBooks),
    };
    var navItems = entriesToItems(feed.entries, coverByPath);
    var sections = [];
    if (recBooks.length > 0) {
      sections.push({
        id: "recommended-shelf",
        title: "为你推荐",
        subtitle: "根据你的 Z-Library 账号偏好精选",
        viewAllPath: server + "/recommended",
        viewAllLabel: "查看全部",
        layout: "row",
        items: recBooks.slice(0, 12),
      });
    }
    if (popBooks.length > 0) {
      sections.push({
        id: "popular-shelf",
        title: "当下热门",
        subtitle: "社区下载与收藏最多的图书",
        viewAllPath: server + "/popular",
        viewAllLabel: "查看全部",
        layout: "row",
        items: popBooks.slice(0, 12),
      });
    }
    var stats = [];
    if (recBooks.length > 0) stats.push({ label: "推荐书目", value: String(recBooks.length) });
    if (popBooks.length > 0) stats.push({ label: "热门榜单", value: String(popBooks.length) });

    var rootOut = {
      path: "/",
      title: "Z-Library 书库",
      subtitle: "封面书架浏览推荐、热门、收藏与历史，点击任意封面查看详情并导入阅读。",
      view: view,
      tabs: tabs,
      breadcrumbs: [{ label: "Z-Library", path: "/" }],
      pageActions: [
        { id: "clear-cache", label: "刷新缓存", actionId: "clear-cache", variant: "ghost" },
      ],
      notice: {
        tone: "info",
        text: "下载电子书会消耗当前 Z-Library 账号的每日下载额度（可在终端运行 zlib profile 查看剩余次数）。",
      },
      hero: {
        badge: "OPDS 书库",
        title: "发现下一本好书",
        subtitle: "支持封面墙、封面卡片与紧凑列表切换；点击任意图书按需查看简介与多格式下载。",
        coverUrl: firstCover(recBooks) || firstCover(popBooks),
        stats: stats,
        action: { label: "逛热门榜", path: server + "/popular" },
      },
      sections: sections,
      defaultHeaders: authHeaders(settings),
      items: navItems,
      hasMore: false,
    };
    return rootOut;
  }

  var rawItems = entriesToItems(feed.entries);
  var filterSpecs = buildFilterSpecs(rawItems);
  var items = applyFiltersAndSort(rawItems, filters, sort, settings.preferredLanguage);
  var feedTitle = localizeFeedTitle(feed.title) || "Z-Library";
  var out = {
    path: url,
    title: feedTitle,
    view: view,
    tabs: tabs,
    breadcrumbs: [
      { label: "Z-Library", path: "/" },
      { label: feedTitle, path: url },
    ],
    pageActions: [
      { id: "clear-cache", label: "刷新缓存", actionId: "clear-cache", variant: "ghost" },
    ],
    filters: filterSpecs,
    sortOptions: buildSortOptions(),
    defaultHeaders: authHeaders(settings),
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
  var server = serverOf(settings);
  var filters = (input && input.filters) || {};
  var sort = (input && input.sort) || "default";
  var url = "";
  if (input && input.cursor && /^https?:\/\//i.test(String(input.cursor))) {
    url = String(input.cursor);
  } else {
    var page = Number((input && input.page) || 1);
    if (!(page >= 1)) page = 1;
    url = server + "/search?q=" + encodeURIComponent(query);
    if (page > 1) url += "&page=" + page;
  }
  var feed = fetchFeed(ctx, url);
  var rawItems = entriesToItems(feed.entries);
  var items = applyFiltersAndSort(rawItems, filters, sort, settings.preferredLanguage);
  var out = {
    path: "search:" + query,
    title: "搜索：" + query,
    view: viewConfigOf(settings),
    tabs: buildTabs(server),
    breadcrumbs: [
      { label: "Z-Library", path: "/" },
      { label: "搜索：" + query, path: url },
    ],
    filters: buildFilterSpecs(rawItems),
    sortOptions: buildSortOptions(),
    defaultHeaders: authHeaders(settings),
    items: items,
    hasMore: Boolean(feed.nextHref),
  };
  if (feed.nextHref) out.nextCursor = feed.nextHref;
  return out;
}

function catalogDetail(ctx, input) {
  var settings = settingsOf(ctx);
  var item = (input && input.item) || {};
  var id = String((input && input.id) || item.id || "").trim();
  var out = {
    id: id,
    defaultHeaders: authHeaders(settings),
  };
  var hasSummary = Boolean(String(item.summary || item.description || "").trim());
  if (!hasSummary) {
    out.detailNotice = {
      tone: "info",
      text: "当前 OPDS 条目未包含简介。若使用 heartleo/zlib，应用本仓库 server/zlib-opds.patch 后即可自动补全完整简介、年份与评分。",
    };
  }
  return out;
}

function catalogAction(ctx, input) {
  var actionId = String((input && input.actionId) || "");
  if (actionId === "clear-cache") {
    for (var i = 0; i < CACHE_KEYS.length; i++) {
      try {
        sip.kv.delete(CACHE_KEYS[i]);
      } catch (err) {
        // Ignore
      }
    }
    return {
      ok: true,
      message: "已清空书库缓存并刷新",
      refresh: true,
    };
  }
  if (actionId === "search-author") {
    var payload = (input && input.payload) || {};
    var author = String(payload.author || (input && input.item && input.item.author) || "").trim();
    if (!author) {
      return { ok: false, message: "未获取到作者信息" };
    }
    return {
      ok: true,
      searchQuery: author,
    };
  }
  return { ok: false, message: "未知操作：" + actionId };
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
  var rawId = String((input && (input.variantId || input.id)) || "").trim();
  if (!rawId) throw new Error("NOT_CONFIGURED: 缺少下载地址");
  var url = resolveUrl(serverOf(settings), rawId);
  var preferredExt = input && input.format ? String(input.format).toLowerCase() : "";
  var ext = preferredExt || formatFromMime("", url);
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
  catalogDetail: catalogDetail,
  catalogAction: catalogAction,
  catalogResolveDownload: catalogResolveDownload,
};
