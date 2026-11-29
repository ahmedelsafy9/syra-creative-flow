// Contact sheets with FFmpeg only (no image library): labelled thumbnails tiled into one PNG.
import fs from 'node:fs';
import path from 'node:path';
import {run} from './lib.mjs';

const BACKSLASH = String.fromCharCode(92);

function fontArg() {
  const candidates =
    process.platform === 'win32'
      ? ['C:/Windows/Fonts/arial.ttf', 'C:/Windows/Fonts/segoeui.ttf']
      : process.platform === 'darwin'
        ? ['/System/Library/Fonts/Supplemental/Arial.ttf', '/System/Library/Fonts/Helvetica.ttc', '/Library/Fonts/Arial.ttf']
        : ['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/usr/share/fonts/dejavu/DejaVuSans.ttf', '/usr/share/fonts/TTF/DejaVuSans.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf'];
  const hit = candidates.find(f => fs.existsSync(f));
  // inside a filter script a drive colon must be escaped
  return hit ? `fontfile='${hit.split(BACKSLASH).join('/').split(':').join(BACKSLASH + ':')}':` : '';
}

/**
 * files: [{file, label}] -> one PNG per page of cols × rows thumbnails. Returns the sheets written.
 * The label is drawn on a dark strip at the top of each thumbnail.
 */
export function makeSheet(files, out, {cols = 3, cell = 640, rows = 4, ffmpeg = 'ffmpeg', aspect = 9 / 16} = {}) {
  const ch = Math.round((cell * aspect) / 2) * 2;
  const per = cols * rows;
  const sheets = [];
  const font = fontArg();
  for (let page = 0; page * per < files.length; page++) {
    const batch = files.slice(page * per, (page + 1) * per);
    const args = ['-v', 'error', '-y'];
    let filter = '';
    const layout = [];
    batch.forEach((f, i) => {
      args.push('-i', f.file);
      const label = String(f.label ?? '').replace(/[^A-Za-z0-9 ._()#+-]/g, ' ');
      filter += `[${i}:v]scale=${cell}:${ch}:force_original_aspect_ratio=decrease,pad=${cell}:${ch}:(ow-iw)/2:(oh-ih)/2:color=0x777777,drawbox=x=0:y=0:w=iw:h=30:color=black@0.72:t=fill,drawtext=${font}text='${label}':x=8:y=6:fontsize=18:fontcolor=white,drawbox=x=0:y=0:w=iw:h=ih:color=0x444444:t=1[v${i}];`;
      layout.push(`${(i % cols) * cell}_${Math.floor(i / cols) * ch}`);
    });
    const file = files.length > per ? out.replace(/(\.\w+)$/, `_${String(page + 1).padStart(2, '0')}$1`) : out;
    fs.mkdirSync(path.dirname(file), {recursive: true});
    // the graph goes in as one argument (no shell involved), which works on every FFmpeg version
    const graph = batch.length === 1 ? filter.replace(/\[v0\];$/, '') : `${filter}${batch.map((_, i) => `[v${i}]`).join('')}xstack=inputs=${batch.length}:layout=${layout.join('|')}:fill=0x777777`;
    run(ffmpeg, [...args, '-filter_complex', graph, '-frames:v', '1', '-update', '1', file]);
    sheets.push(file);
  }
  return sheets;
}
