---
'@cherrystudio/web-search': patch
---

Jina Reader now rejects with `page_not_found` when it reports that the target page returned HTTP 404 or 410, instead of returning the site's error page as content.
