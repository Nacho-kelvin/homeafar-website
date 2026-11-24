(function () {
  function resized(url, width) {
    try {
      var image = new URL(url, window.location.origin);
      if (!image.pathname.includes('/storage/v1/object/public/')) return url;
      image.pathname = image.pathname.replace('/storage/v1/object/public/', '/storage/v1/render/image/public/');
      image.searchParams.set('width', String(width));
      image.searchParams.set('quality', '72');
      image.searchParams.set('resize', 'contain');
      return image.toString();
    } catch (_) { return url; }
  }
  function optimize(root) {
    root.querySelectorAll('.ev-card img[src]').forEach(function (image) {
      if (image.dataset.optimized) return;
      var original = image.getAttribute('src');
      var small = resized(original, 480);
      var medium = resized(original, 640);
      var large = resized(original, 800);
      if (small === original) return;
      image.src = medium;
      image.srcset = small + ' 480w, ' + medium + ' 640w, ' + large + ' 800w';
      image.sizes = '(max-width: 699px) 92vw, 360px';
      image.dataset.optimized = 'true';
    });
  }
  optimize(document);
  new MutationObserver(function () { optimize(document); }).observe(document.body, { childList: true, subtree: true });
})();
