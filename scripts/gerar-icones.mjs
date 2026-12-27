// Gera ícones e telas de abertura (web, Android e iOS) a partir de recursos/logo-original.png.
// Uso: npm run icones
import { readdirSync, copyFileSync } from 'node:fs';
import sharp from 'sharp';

const VERDE = '#4c8534';
const origem = 'recursos/logo-original.png';

// Recorta o prédio e transforma o fundo verde em transparência.
const corte = { left: 162, top: 138, width: 148, height: 190 };
const { data, info } = await sharp(origem).extract(corte).resize({ width: 888, kernel: 'lanczos3' })
  .removeAlpha().raw().toBuffer({ resolveWithObject: true });
const rgba = Buffer.alloc(info.width * info.height * 4, 255);
for (let i = 0; i < info.width * info.height; i++) {
  const branco = (data[i * 3 + 2] - 52) / 203; // no canal azul o fundo vale 52 e o traço, 255
  rgba[i * 4 + 3] = Math.max(0, Math.min(255, Math.round((branco - 0.12) * 1.4 * 255)));
}
const predio = await sharp(rgba, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();

async function quadro(largura, altura, tamanho, saida, fundo = VERDE) {
  const desenho = await sharp(predio).resize({ height: Math.round(tamanho) }).toBuffer();
  let img = sharp({ create: { width: largura, height: altura, channels: 4, background: fundo ?? '#0000' } })
    .composite([{ input: desenho }]);
  if (fundo) img = img.removeAlpha(); // a App Store recusa ícone com transparência
  await img.png({ compressionLevel: 9 }).toFile(saida);
}
const icone = (lado, saida) => quadro(lado, lado, lado * 0.68, saida);

copyFileSync(origem, 'public/logo.png');
await sharp(predio).resize({ width: 360 }).png().toFile('public/predio.png');
await icone(48, 'public/favicon.png');
await icone(192, 'public/icone-192.png');
await icone(512, 'public/icone-512.png');

const res = 'android/app/src/main/res/';
for (const [dpi, lado] of Object.entries({ mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 })) {
  const pasta = `${res}mipmap-${dpi}/`;
  await icone(lado, `${pasta}ic_launcher.png`);
  const circulo = Buffer.from(`<svg width="${lado}" height="${lado}"><circle cx="50%" cy="50%" r="50%"/></svg>`);
  await sharp(`${pasta}ic_launcher.png`).ensureAlpha().composite([{ input: circulo, blend: 'dest-in' }])
    .png().toFile(`${pasta}ic_launcher_round.png`);
  const camada = lado * 2.25; // 108dp, com o desenho dentro da área segura de 66dp
  await quadro(camada, camada, camada * 0.5, `${pasta}ic_launcher_foreground.png`, null);
}
for (const pasta of readdirSync(res).filter((p) => p.startsWith('drawable'))) {
  const arquivo = `${res}${pasta}/splash.png`;
  if (!readdirSync(res + pasta).includes('splash.png')) continue;
  const { width, height } = await sharp(arquivo).metadata();
  await quadro(width, height, Math.min(width, height) * 0.4, arquivo);
}
const ios = 'ios/App/App/Assets.xcassets/';
await icone(1024, `${ios}AppIcon.appiconset/AppIcon-512@2x.png`);
for (const n of ['', '-1', '-2']) await quadro(2732, 2732, 700, `${ios}Splash.imageset/splash-2732x2732${n}.png`);
