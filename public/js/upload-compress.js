/* 上传前图片压缩：把手机原图压到长边 1600px 的 webp
 * - 小于 500KB 的图不动，避免无意义的有损压缩
 * - GIF / SVG 直接放行（压缩会破坏动画或矢量）
 * - 压缩后如果反而更大，仍返回原文件
 * 用法：const f = await window.HPAImage.compress(file)
 */
(function () {
  'use strict';
  if (window.HPAImage) return;

  const MAX_EDGE = 1600;
  const QUALITY = 0.85;
  const SKIP_UNDER = 500 * 1024;

  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = (err) => {
        URL.revokeObjectURL(url);
        reject(err);
      };
      img.src = url;
    });
  }

  async function compress(file) {
    if (!file || !/^image\//.test(file.type || '')) return file;
    if (/gif|svg/.test(file.type)) return file;
    if (file.size <= SKIP_UNDER) return file;

    try {
      const img = await loadImage(file);
      const scale = Math.min(1, MAX_EDGE / Math.max(img.width, img.height));
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return file;
      ctx.drawImage(img, 0, 0, width, height);

      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', QUALITY));
      if (!blob || blob.size >= file.size) return file;

      const name = String(file.name || 'image').replace(/\.[^.]+$/, '') + '.webp';
      return new File([blob], name, { type: 'image/webp', lastModified: Date.now() });
    } catch (err) {
      return file; // 压缩失败就传原图，交给服务端 2MB 校验兜底
    }
  }

  window.HPAImage = { compress, MAX_EDGE };
})();
