// Chart fixes for @aiden0z/pptx-renderer 1.4.0 (Apache-2.0), applied while
// bundling. The version is pinned; the build fails if a patch stops applying.
import { readFile } from 'node:fs/promises';

const PATCHES = [
  // PowerPoint stores the grid step (c:majorUnit); the renderer ignored it.
  ['    min: u !== void 0 && !isNaN(u) ? u : void 0,', '    unit: parseFloat(e.child("majorUnit").attr("val")) || void 0,\n    min: u !== void 0 && !isNaN(u) ? u : void 0,'],
  ['if (n === "value" && (t.min !== void 0', 'if (n === "value" && t.unit && (e.interval = t.unit), n === "value" && (t.min !== void 0'],
  // With a stored step, a scatter axis ends at the next step past the data.
  ['      let z = dr(L, M, A);\n      z > L && z - L < w * 0.25 && (z += w), v.max = z;',
    '      let z = v.interval ? Math.ceil((L + (L - Math.min(0, M)) * 0.05) / v.interval) * v.interval : dr(L, M, A);\n      !v.interval && z > L && z - L < w * 0.25 && (z += w), v.max = z;'],
  // A slide is photographed as soon as it is drawn: no chart animation.
  ['a.setOption(t), n == null || n.add(a);', 'a.setOption({ ...t, animation: !1 }), n == null || n.add(a);'],
];

export const pptxPatches = {
  name: 'pptx-patches',
  setup(build) {
    build.onLoad({ filter: /aiden0z-pptx-renderer\.es\.js$/ }, async (args) => {
      let js = (await readFile(args.path, 'utf8')).replace(/\r\n/g, '\n');
      for (const [from, to] of PATCHES) {
        if (!js.includes(from)) throw new Error('pptx-renderer patch no longer applies: ' + from.slice(0, 60));
        js = js.replace(from, to);
      }
      return { contents: js, loader: 'js' };
    });
  },
};