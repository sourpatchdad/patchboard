// Pictures for the demo's Pictures widget, drawn: hills, water and a sky at
// six times of the day, so nobody's photo is in the code.

const scene = (w: number, h: number, sky: [string, string], sun: [number, number, string], hills: string[], water?: string): string => {
  const ridge = (y: number, tall: number, shift: number) => {
    let d = `M0 ${h}V${Math.round(y)}`;
    for (let i = 0; i <= 6; i++) d += `Q${Math.round(((i + 0.5) * w) / 6)} ${Math.round(y - tall * Math.abs(Math.sin(i * 1.7 + shift)))} ${Math.round(((i + 1) * w) / 6)} ${Math.round(y - tall * 0.3 * Math.abs(Math.cos(i * 2.3 + shift)))}`;
    return `${d}V${h}Z`;
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#s)"/><circle cx="${w * sun[0]}" cy="${h * sun[1]}" r="${Math.min(w, h) * 0.07}" fill="${sun[2]}"/>${hills.map((c, i) => `<path d="${ridge(h * (0.55 + i * 0.13), h * 0.2, i * 1.3)}" fill="${c}"/>`).join('')}${water ? `<rect y="${h * 0.84}" width="${w}" height="${h * 0.16}" fill="${water}"/>` : ''}</svg>`;
};

export const DEMO_PICTURES: string[] = [
  scene(1500, 1000, ['#e9b48f', '#f6e3cf'], [0.7, 0.42, '#fff4e0'], ['#a9857c', '#7b6467', '#4c4450']),
  scene(1500, 1000, ['#7fa7c4', '#dfe9ec'], [0.24, 0.2, '#fdfaf0'], ['#87a08c', '#5d7f6b', '#3b5a4b'], '#6f97a8'),
  scene(1000, 1400, ['#39436a', '#b98a94'], [0.5, 0.36, '#f3d9bf'], ['#5e5674', '#3d3b58', '#23253b']),
  scene(1500, 1000, ['#b9c9cf', '#eef0ec'], [0.8, 0.18, '#ffffff'], ['#a8b4b4', '#7d8f90', '#55696c'], '#93a7ac'),
  scene(1500, 1000, ['#1d2840', '#4a5d7e'], [0.32, 0.22, '#e8ecf4'], ['#33435f', '#233049', '#141d30'], '#1a2740'),
  scene(1500, 1000, ['#8dbb9f', '#f1ecc9'], [0.6, 0.26, '#fff9dc'], ['#9bb07a', '#6f8f5b', '#476640']),
];
