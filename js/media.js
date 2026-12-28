/* 图片解码、压缩和本地媒体显示。所有上传图都重新编码，照片不占 localStorage。 */
(function (global) {
  const Store = global.Store;
  const MAX_FILE_BYTES = 20 * 1024 * 1024;
  const ALLOWED = /^image\/(jpeg|png|webp|gif|avif)$/i;

  async function prepare(file, kind = 'photo', pointId = '') {
    if (!file || !file.size) throw new Error('请选择一张有效图片');
    if (file.size > MAX_FILE_BYTES) throw new Error('图片超过 20 MB，请选择小一些的照片');
    if (!ALLOWED.test(file.type)) throw new Error('请使用 JPG、PNG、WebP、GIF 或 AVIF 图片；HEIC 请先转换为 JPG');
    const url = URL.createObjectURL(file);
    const img = new Image();
    try {
      await new Promise((resolve, reject) => {
        img.onload = resolve; img.onerror = () => reject(new Error('这张图片无法解码，请重新选择'));
        img.src = url;
      });
      if (!img.naturalWidth || !img.naturalHeight || img.naturalWidth * img.naturalHeight > 50000000) throw new Error('图片尺寸过大，请先缩小后上传');
      const canvas = document.createElement('canvas');
      const avatar = kind === 'avatar';
      const scale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
      canvas.width = avatar ? 256 : Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = avatar ? 256 : Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('当前浏览器无法处理照片');
      ctx.fillStyle = '#10152c'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (avatar) {
        const edge = Math.min(img.naturalWidth, img.naturalHeight);
        ctx.drawImage(img, (img.naturalWidth - edge) / 2, (img.naturalHeight - edge) / 2, edge, edge, 0, 0, 256, 256);
      } else ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      let quality = avatar ? .85 : .8, dataUrl = canvas.toDataURL('image/jpeg', quality);
      while (dataUrl.length > 650000 && quality > .4) { quality -= .1; dataUrl = canvas.toDataURL('image/jpeg', quality); }
      if (dataUrl.length > 700000) throw new Error('照片压缩后仍然过大，请换一张照片');
      return { id: 'media-' + Store.uid(), kind: avatar ? 'avatar' : 'photo', mime: 'image/jpeg',
        dataUrl, createdAt: Date.now(), pointId, width: canvas.width, height: canvas.height };
    } finally { URL.revokeObjectURL(url); }
  }

  async function save(prepared) { await Store.saveMedia(prepared); return prepared.id; }
  async function hydrate(root = document) {
    const nodes = Array.from(root.querySelectorAll('[data-media]'));
    await Promise.all(nodes.map(async node => {
      const id = node.dataset.media;
      try {
        const row = await Store.getMediaData(id);
        if (!node.isConnected || node.dataset.media !== id) return;
        if (row && /^data:image\/(jpeg|png|webp);base64,/i.test(row.dataUrl)) {
          node.src = row.dataUrl; node.classList.remove('media-missing');
        } else { node.classList.add('media-missing'); node.alt = '照片未在本机保存'; }
      } catch (_) { if (node.isConnected) { node.classList.add('media-missing'); node.alt = '照片暂不可用'; } }
    }));
  }

  async function postcard(checkin) {
    const row = await Store.getMediaData(checkin.photoId);
    if (!row) throw new Error('这张照片未在本机保存');
    const image = new Image();
    await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = row.dataUrl; });
    const canvas = document.createElement('canvas'); canvas.width = 900; canvas.height = 1100;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#10152c'; ctx.fillRect(0, 0, 900, 1100);
    const box = { x: 36, y: 36, w: 828, h: 760 };
    const scale = Math.max(box.w / image.width, box.h / image.height);
    ctx.save(); ctx.beginPath(); ctx.rect(box.x, box.y, box.w, box.h); ctx.clip();
    ctx.drawImage(image, box.x + (box.w - image.width * scale) / 2, box.y + (box.h - image.height * scale) / 2, image.width * scale, image.height * scale); ctx.restore();
    ctx.strokeStyle = '#d9b25c'; ctx.lineWidth = 8; ctx.strokeRect(box.x, box.y, box.w, box.h);
    ctx.fillStyle = '#f2a04a'; ctx.font = 'bold 24px sans-serif'; ctx.fillText('又见 · 城市旅迹', 42, 850);
    ctx.fillStyle = '#f3ecd9'; ctx.font = 'bold 42px sans-serif';
    let name = checkin.name; while (ctx.measureText(name).width > 790) name = name.slice(0, -2) + '…';
    ctx.fillText(name, 42, 910); ctx.font = '26px sans-serif';
    ctx.fillText(Store.state.profile.name + '  ·  ' + new Date(checkin.ts).toLocaleDateString('zh-CN'), 42, 960);
    ctx.font = '22px sans-serif'; ctx.fillText(checkin.simulated ? '演示照片打卡 · 城市探索纪念' : '照片打卡 · 把相遇收藏成回忆', 42, 1020);
    return new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .9));
  }

  global.Media = { prepare, save, hydrate, postcard };
})(window);
