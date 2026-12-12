/**
 * 治愈系矢量图标绘制工具（纯 Canvas 2D 路径绘制，跨设备不依赖系统字体/Emoji）
 */

function strokeSetup(ctx, color, width = 1.8) {
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
}

function drawHeart(ctx, cx, cy, r, color, filled = true) {
  ctx.save();
  strokeSetup(ctx, color, 1.6);
  ctx.beginPath();
  ctx.moveTo(cx, cy + r * 0.72);
  ctx.bezierCurveTo(cx - r * 1.15, cy + r * 0.05, cx - r * 0.85, cy - r * 0.85, cx, cy - r * 0.22);
  ctx.bezierCurveTo(cx + r * 0.85, cy - r * 0.85, cx + r * 1.15, cy + r * 0.05, cx, cy + r * 0.72);
  ctx.closePath();
  if (filled) ctx.fill();
  else ctx.stroke();
  ctx.restore();
}

function drawMapIcon(ctx, cx, cy, r, color) {
  ctx.save();
  strokeSetup(ctx, color, 1.7);
  const w = r * 1.65;
  const h = r * 1.35;
  const x0 = cx - w / 2;
  const y0 = cy - h / 2;
  ctx.beginPath();
  ctx.moveTo(x0, y0 + 2);
  ctx.lineTo(x0 + w / 3, y0);
  ctx.lineTo(x0 + (w * 2) / 3, y0 + 3);
  ctx.lineTo(x0 + w, y0);
  ctx.lineTo(x0 + w, y0 + h - 2);
  ctx.lineTo(x0 + (w * 2) / 3, y0 + h);
  ctx.lineTo(x0 + w / 3, y0 + h - 3);
  ctx.lineTo(x0, y0 + h);
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x0 + w / 3, y0);
  ctx.lineTo(x0 + w / 3, y0 + h - 3);
  ctx.moveTo(x0 + (w * 2) / 3, y0 + 3);
  ctx.lineTo(x0 + (w * 2) / 3, y0 + h);
  ctx.stroke();
  ctx.restore();
}

function drawHomeIcon(ctx, cx, cy, r, color) {
  ctx.save();
  strokeSetup(ctx, color, 1.8);
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.9, cy - r * 0.05);
  ctx.lineTo(cx, cy - r * 0.85);
  ctx.lineTo(cx + r * 0.9, cy - r * 0.05);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.62, cy + r * 0.05);
  ctx.lineTo(cx - r * 0.62, cy + r * 0.78);
  ctx.lineTo(cx + r * 0.62, cy + r * 0.78);
  ctx.lineTo(cx + r * 0.62, cy + r * 0.05);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.2, cy + r * 0.78);
  ctx.lineTo(cx - r * 0.2, cy + r * 0.34);
  ctx.lineTo(cx + r * 0.2, cy + r * 0.34);
  ctx.lineTo(cx + r * 0.2, cy + r * 0.78);
  ctx.stroke();
  ctx.restore();
}

function drawMusicIcon(ctx, cx, cy, r, color, muted = false) {
  ctx.save();
  strokeSetup(ctx, color, 1.7);
  ctx.beginPath();
  ctx.arc(cx - r * 0.42, cy + r * 0.48, r * 0.26, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx + r * 0.45, cy + r * 0.34, r * 0.26, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.18, cy + r * 0.44);
  ctx.lineTo(cx - r * 0.18, cy - r * 0.6);
  ctx.lineTo(cx + r * 0.69, cy - r * 0.75);
  ctx.lineTo(cx + r * 0.69, cy + r * 0.3);
  ctx.stroke();
  if (muted) {
    ctx.strokeStyle = '#c85b53';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.82, cy - r * 0.78);
    ctx.lineTo(cx + r * 0.85, cy + r * 0.78);
    ctx.stroke();
  }
  ctx.restore();
}

function drawSaveIcon(ctx, cx, cy, r, color) {
  ctx.save();
  strokeSetup(ctx, color, 1.75);
  ctx.beginPath();
  ctx.moveTo(cx, cy - r * 0.72);
  ctx.lineTo(cx, cy + r * 0.28);
  ctx.moveTo(cx - r * 0.38, cy - r * 0.08);
  ctx.lineTo(cx, cy + r * 0.32);
  ctx.lineTo(cx + r * 0.38, cy - r * 0.08);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.76, cy + r * 0.25);
  ctx.lineTo(cx - r * 0.76, cy + r * 0.72);
  ctx.lineTo(cx + r * 0.76, cy + r * 0.72);
  ctx.lineTo(cx + r * 0.76, cy + r * 0.25);
  ctx.stroke();
  ctx.restore();
}

function drawBackIcon(ctx, cx, cy, r, color) {
  ctx.save();
  strokeSetup(ctx, color, 2.0);
  ctx.beginPath();
  ctx.moveTo(cx + r * 0.65, cy);
  ctx.lineTo(cx - r * 0.65, cy);
  ctx.moveTo(cx - r * 0.12, cy - r * 0.52);
  ctx.lineTo(cx - r * 0.65, cy);
  ctx.lineTo(cx - r * 0.12, cy + r * 0.52);
  ctx.stroke();
  ctx.restore();
}

function drawCloseIcon(ctx, cx, cy, r, color) {
  ctx.save();
  strokeSetup(ctx, color, 2.0);
  const d = r * 0.56;
  ctx.beginPath();
  ctx.moveTo(cx - d, cy - d);
  ctx.lineTo(cx + d, cy + d);
  ctx.moveTo(cx + d, cy - d);
  ctx.lineTo(cx - d, cy + d);
  ctx.stroke();
  ctx.restore();
}

function drawLampIcon(ctx, cx, cy, r, color) {
  ctx.save();
  ctx.fillStyle = '#f5a623';
  ctx.beginPath();
  ctx.moveTo(cx, cy - r * 0.92);
  ctx.quadraticCurveTo(cx + r * 0.45, cy - r * 0.35, cx, cy - r * 0.05);
  ctx.quadraticCurveTo(cx - r * 0.45, cy - r * 0.35, cx, cy - r * 0.92);
  ctx.fill();
  strokeSetup(ctx, color, 1.75);
  ctx.beginPath();
  ctx.rect(cx - r * 0.34, cy + r * 0.05, r * 0.68, r * 0.74);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.55, cy + r * 0.8);
  ctx.lineTo(cx + r * 0.55, cy + r * 0.8);
  ctx.stroke();
  ctx.restore();
}

function drawFlowerIcon(ctx, cx, cy, r) {
  ctx.save();
  ctx.fillStyle = '#ea8ca6';
  for (let i = 0; i < 5; i++) {
    const ang = (i * Math.PI * 2) / 5 - Math.PI / 2;
    const px = cx + Math.cos(ang) * r * 0.44;
    const py = cy + Math.sin(ang) * r * 0.44;
    ctx.beginPath();
    ctx.arc(px, py, r * 0.32, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#ffd666';
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.24, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawDoorIcon(ctx, cx, cy, r, color) {
  ctx.save();
  strokeSetup(ctx, color, 1.85);
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.56, cy + r * 0.78);
  ctx.lineTo(cx - r * 0.56, cy - r * 0.22);
  ctx.arc(cx, cy - r * 0.22, r * 0.56, Math.PI, 0, false);
  ctx.lineTo(cx + r * 0.56, cy + r * 0.78);
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx + r * 0.24, cy + r * 0.12, r * 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawBowlIcon(ctx, cx, cy, r, color) {
  ctx.save();
  strokeSetup(ctx, color, 1.75);
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.82, cy + r * 0.05);
  ctx.lineTo(cx + r * 0.82, cy + r * 0.05);
  ctx.lineTo(cx + r * 0.56, cy + r * 0.65);
  ctx.lineTo(cx - r * 0.56, cy + r * 0.65);
  ctx.closePath();
  ctx.stroke();
  ctx.fillStyle = '#e09f3e';
  for (const dx of [-0.3, 0, 0.3]) {
    ctx.beginPath();
    ctx.arc(cx + r * dx, cy - r * 0.16, r * 0.16, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawPawIcon(ctx, cx, cy, r, color) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(cx, cy + r * 0.26, r * 0.44, r * 0.34, 0, 0, Math.PI * 2);
  ctx.fill();
  const toes = [
    [-0.56, -0.18],
    [-0.2, -0.52],
    [0.2, -0.52],
    [0.56, -0.18],
  ];
  for (const [dx, dy] of toes) {
    ctx.beginPath();
    ctx.arc(cx + r * dx, cy + r * dy, r * 0.17, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawCameraIcon(ctx, cx, cy, r, color) {
  ctx.save();
  strokeSetup(ctx, color, 1.75);
  ctx.beginPath();
  ctx.rect(cx - r * 0.82, cy - r * 0.42, r * 1.64, r * 1.1);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.36, cy - r * 0.42);
  ctx.lineTo(cx - r * 0.22, cy - r * 0.68);
  ctx.lineTo(cx + r * 0.22, cy - r * 0.68);
  ctx.lineTo(cx + r * 0.36, cy - r * 0.42);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy + r * 0.12, r * 0.32, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawSparkleIcon(ctx, cx, cy, r, color) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx, cy - r * 0.9);
  ctx.quadraticCurveTo(cx + r * 0.15, cy - r * 0.15, cx + r * 0.9, cy);
  ctx.quadraticCurveTo(cx + r * 0.15, cy + r * 0.15, cx, cy + r * 0.9);
  ctx.quadraticCurveTo(cx - r * 0.15, cy + r * 0.15, cx - r * 0.9, cy);
  ctx.quadraticCurveTo(cx - r * 0.15, cy - r * 0.15, cx, cy - r * 0.9);
  ctx.fill();
  ctx.restore();
}

function drawImportIcon(ctx, cx, cy, r, color) {
  ctx.save();
  strokeSetup(ctx, color, 1.75);
  // 向上箭头从托盘导入
  ctx.beginPath();
  ctx.moveTo(cx, cy + r * 0.35);
  ctx.lineTo(cx, cy - r * 0.72);
  ctx.moveTo(cx - r * 0.38, cy - r * 0.34);
  ctx.lineTo(cx, cy - r * 0.75);
  ctx.lineTo(cx + r * 0.38, cy - r * 0.34);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.76, cy + r * 0.25);
  ctx.lineTo(cx - r * 0.76, cy + r * 0.72);
  ctx.lineTo(cx + r * 0.76, cy + r * 0.72);
  ctx.lineTo(cx + r * 0.76, cy + r * 0.25);
  ctx.stroke();
  ctx.restore();
}

function drawPaletteIcon(ctx, cx, cy, r, color) {
  ctx.save();
  strokeSetup(ctx, color, 1.7);
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.82, 0.25 * Math.PI, 1.85 * Math.PI);
  ctx.quadraticCurveTo(cx + r * 0.35, cy + r * 0.15, cx + r * 0.56, cy + r * 0.56);
  ctx.stroke();
  const dots = [
    [-0.36, -0.25, '#e89a4a'],
    [0.05, -0.45, '#ea8ca6'],
    [0.42, -0.15, '#72a863'],
    [-0.35, 0.26, '#7ba7d7'],
  ];
  for (const [dx, dy, col] of dots) {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(cx + r * dx, cy + r * dy, r * 0.16, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawBowIcon(ctx, cx, cy, r, color) {
  ctx.save();
  strokeSetup(ctx, color, 1.7);
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx - r * 0.8, cy - r * 0.48);
  ctx.lineTo(cx - r * 0.8, cy + r * 0.48);
  ctx.closePath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + r * 0.8, cy - r * 0.48);
  ctx.lineTo(cx + r * 0.8, cy + r * 0.48);
  ctx.closePath();
  ctx.stroke();
  ctx.fillStyle = '#ea8ca6';
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawPlusIcon(ctx, cx, cy, r, color) {
  ctx.save();
  strokeSetup(ctx, color, 2.2);
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.65, cy);
  ctx.lineTo(cx + r * 0.65, cy);
  ctx.moveTo(cx, cy - r * 0.65);
  ctx.lineTo(cx, cy + r * 0.65);
  ctx.stroke();
  ctx.restore();
}

function drawToyIcon(ctx, cx, cy, r, color) {
  ctx.save();
  strokeSetup(ctx, color, 1.65);
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.68, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx - r * 0.12, cy - r * 0.05, r * 0.45, -0.8, 1.8);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx + r * 0.48, cy + r * 0.48);
  ctx.quadraticCurveTo(cx + r * 0.9, cy + r * 0.55, cx + r * 0.72, cy + r * 0.85);
  ctx.stroke();
  ctx.restore();
}

function drawFurnIcon(ctx, cx, cy, r, color) {
  ctx.save();
  strokeSetup(ctx, color, 1.7);
  // 沙发/家具轮廓图标
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.72, cy + r * 0.15);
  ctx.lineTo(cx - r * 0.72, cy - r * 0.35);
  ctx.lineTo(cx + r * 0.72, cy - r * 0.35);
  ctx.lineTo(cx + r * 0.72, cy + r * 0.15);
  ctx.stroke();
  ctx.beginPath();
  ctx.rect(cx - r * 0.85, cy + r * 0.05, r * 1.7, r * 0.45);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.62, cy + r * 0.5);
  ctx.lineTo(cx - r * 0.62, cy + r * 0.78);
  ctx.moveTo(cx + r * 0.62, cy + r * 0.5);
  ctx.lineTo(cx + r * 0.62, cy + r * 0.78);
  ctx.stroke();
  ctx.restore();
}

module.exports = {
  drawHeart,
  drawMapIcon,
  drawHomeIcon,
  drawMusicIcon,
  drawSaveIcon,
  drawImportIcon,
  drawBackIcon,
  drawCloseIcon,
  drawLampIcon,
  drawFlowerIcon,
  drawDoorIcon,
  drawBowlIcon,
  drawPawIcon,
  drawCameraIcon,
  drawSparkleIcon,
  drawPaletteIcon,
  drawBowIcon,
  drawPlusIcon,
  drawToyIcon,
  drawFurnIcon,
};
