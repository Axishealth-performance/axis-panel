/* PDF de la valoración para el cliente, con el aspecto del panel.
 *
 * Las páginas se dibujan una sola vez, en SVG: es lo que se ve en pantalla y lo que se convierte en
 * PDF (con letra de verdad, no una foto). Los datos vienen de paraCliente() en valoraciones-motor.js.
 * Los gráficos cuentan lo que se ha registrado; no hay notas ni porcentajes, porque la valoración es
 * cualitativa. Las librerías del PDF y las letras solo se descargan al pedir el primer PDF.
 */
(function () {
  "use strict";
  const W = 595, H = 842, M = 32, A = W - 2 * M, PIE = 48;
  const C = { tinta: "#12211B", tinta2: "#1E3A33", verde: "#2F6F6D", claro: "#7CC4B8", suave: "#E3F0EF", fondo: "#F1F5F3", gris: "#5A6B63", linea: "#E3E9E6", ambar: "#E9A23B", ambarSuave: "#FDF0DC", ambarTexto: "#7A4F00", blanco: "#FFFFFF" };
  const LETRAS = { r: ["Barlow", 400, "Barlow-Regular"], m: ["Barlow", 500, "Barlow-Medium"], s: ["Barlow", 600, "Barlow-SemiBold"], b: ["Barlow", 700, "Barlow-Bold"], c: ["Barlow Condensed", 700, "BarlowCondensed-Bold"] };
  const LIBS = [
    ["https://cdn.jsdelivr.net/npm/jspdf@4.2.1/dist/jspdf.umd.min.js", "sha384-qovJwSBbRDPP5cEjCp8S0UP66wrvnjaa60XMOGzTNanrThcrGfXfnZkvgY8N1KT3"],
    ["https://cdn.jsdelivr.net/npm/svg2pdf.js@2.10.0/dist/svg2pdf.umd.min.js", "sha384-uCkUorHW/3lY1k/+cq68yyQlxSr6/G2ukOrGX4/rYZcOJB1li7krlvT0FMN+2lQL"]
  ];
  const lienzo = document.createElement("canvas").getContext("2d");
  let logo = "", cargadas = 0, enPdf = false;

  const limpio = (t) => String(t == null ? "" : t).replace(/\s*[\p{Extended_Pictographic}\p{Emoji_Modifier}\u200D\uFE0F]+/gu, "").replace(/→/g, "›").replace(/[\u0000-\u0008\u000B-\u001F]/g, " ");
  const esc = (t) => limpio(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const n1 = (x) => Math.round(x * 100) / 100;
  const ancho = (t, l, z) => { lienzo.font = `${LETRAS[l][1]} ${z}px "${LETRAS[l][0]}"`; return lienzo.measureText(limpio(t)).width; };
  // Parte un texto en líneas que caben. Si pasa de `max` líneas, corta con puntos suspensivos.
  function partir(t, l, z, w, max) {
    const out = [];
    for (const parrafo of limpio(t).split("\n")) {
      let linea = "";
      for (let p of parrafo.split(/\s+/).filter(Boolean)) {
        while (ancho(p, l, z) > w) { let k = p.length - 1; while (k > 1 && ancho(p.slice(0, k), l, z) > w) k--; if (linea) { out.push(linea); linea = ""; } out.push(p.slice(0, k)); p = p.slice(k); }
        if (linea && ancho(linea + " " + p, l, z) > w) { out.push(linea); linea = p; } else linea = linea ? linea + " " + p : p;
      }
      if (linea) out.push(linea);
    }
    if (max && out.length > max) { let u = out[max - 1]; while (u && ancho(u + "…", l, z) > w) u = u.slice(0, -1).trim(); return out.slice(0, max - 1).concat([u + "…"]); }
    return out;
  }
  const texto = (x, y, t, l, z, color, ancla) => `<text x="${n1(ancla ? x - ancho(t, l, z) / (ancla === "end" ? 1 : 2) : x)}" y="${n1(y)}" ${enPdf ? `font-family="ax${l}"` : `font-family="${LETRAS[l][0]}, sans-serif" font-weight="${LETRAS[l][1]}"`} font-size="${z}" fill="${color}">${esc(t)}</text>`;
  const parrafo = (x, y, ls, l, z, color, alto) => ls.map((t, i) => texto(x, y + i * alto, t, l, z, color)).join("");
  const caja = (x, y, w, h, r, f, borde) => `<rect x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}" rx="${r}" ry="${r}" fill="${f}"${borde ? ` stroke="${borde}" stroke-width="0.8"` : ""}/>`;
  const punto = (x, y, r, f, extra) => `<circle cx="${n1(x)}" cy="${n1(y)}" r="${r}" fill="${f}" ${extra || ""}/>`;
  const trazo = (d, color, g) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${g}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const chip = (x, y, t, f, color, ancla) => { const w = ancho(t, "s", 9.5) + 18; const x0 = ancla === "end" ? x - w : x; return caja(x0, y, w, 19, 9.5, f) + texto(x0 + 9, y + 12.8, t, "s", 9.5, color); };
  const visto = (x, y, color) => trazo(`M${x - 3.6} ${y + .2} L${x - 1} ${y + 2.8} L${x + 3.8} ${y - 2.8}`, color, 1.7);
  const arco = (cx, cy, r, a0, a1, color, g) => { const p = (a) => { const t = (a - 90) * Math.PI / 180; return `${n1(cx + r * Math.cos(t))} ${n1(cy + r * Math.sin(t))}`; }; return `<path d="M${p(a0)} A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${p(a1)}" fill="none" stroke="${color}" stroke-width="${g}" stroke-linecap="round"/>`; };

  // Muñecos de cada movimiento en 48×48: [cabeza x, cabeza y, [líneas del cuerpo], [líneas de apoyo]]
  const FIG = {
    "GM-01": [28, 10, ["M26 17 L18 29 L31 31 L26 43 L33 43", "M26 18 L35 6"]],
    "GM-02": [22, 8, ["M22 15 L22 29 L22 43 L27 43", "M22 29 L33 27 L34 37 L38 36", "M13 18 L31 18"], ["M41 43 L41 34"]],
    "GM-03": [37, 32, ["M29 43 L23 43 L23 30 L21 18 L32 23 L34 27", "M32 24 L30 39"]],
    "GM-04": [7, 35, ["M13 38 L27 38 L43 38", "M27 38 L33 15"], ["M4 43 L44 43"]],
    "GM-05": [24, 8, ["M24 15 L24 29 L19 43", "M24 29 L29 43", "M24 18 L35 21", "M24 18 L14 22"], ["M11 31 C14 38 34 38 37 31", "M37 31 L33 32", "M37 31 L38 35"]],
    "GM-06": [13, 14, ["M23 43 L26 30 L19 18", "M19 18 L15 4", "M23 43 L28 43"]],
    "GM-07": [24, 8, ["M24 16 L24 31 L20 43", "M24 31 L28 43", "M24 18 L33 11 L27 22", "M24 18 L15 27 L22 29"]],
    "GM-08": [23, 7, ["M22 14 L18 24 L25 30 L21 36", "M18 24 L31 29 L33 41"], ["M8 43 L8 37 L25 37 L25 43"]],
    "GM-09": [39, 14, ["M31 43 L25 43 L27 32 L18 23 L33 17", "M32 18 L32 30"]],
    "GM-10": [24, 13, ["M24 20 L24 32 L20 43", "M24 32 L28 43", "M24 21 L15 5", "M24 21 L33 5"]],
    "GM-11": [23, 8, ["M23 15 L23 28 L35 30 L35 43 L39 43", "M23 28 L17 39 L8 42"]],
    "GM-12": [38, 26, ["M41 42 L32 29 L16 29 L22 42 L9 42"], ["M4 45 L44 45"]]
  };
  function figura(id, x, y, t, color, apoyo) {
    const f = FIG[id]; if (!f) return punto(x + t / 2, y + t / 2, t / 6, color);
    const k = t / 48;
    return `<g transform="translate(${n1(x)} ${n1(y)}) scale(${n1(k * 100) / 100})">` + (f[3] || []).map((d) => trazo(d, apoyo, 2.2)).join("") + f[2].map((d) => trazo(d, color, 3.6)).join("") + punto(f[0], f[1], 4.6, color) + "</g>";
  }
  // Cuerpo de espaldas (izquierda a la izquierda), en 120×250. Los puntos salen de lo observado.
  const PUNTOS = { ankle: [[46, 226, "Izquierda"], [74, 226, "Derecha"]], unilateral: [[45, 176, "Izquierda"], [75, 176, "Derecha"]], hip: [[60, 122]], flexion: [[47, 150], [73, 150]], overhead: [[35, 56, "Izquierda"], [85, 56, "Derecha"]], extension: [[60, 98]], rotation: [[60, 74]] };
  const CORTO = { ankle: "Tobillo y pie", unilateral: "Apoyo a una pierna", hip: "Cadera y lumbar", flexion: "Flexión", overhead: "Hombros", extension: "Extensión", rotation: "Giro" };
  function cuerpo(x, y, zonas, k) {
    const s = "#D5E0DB";
    let d = `<g transform="translate(${n1(x)} ${n1(y)}) scale(${k})">` + punto(60, 18, 13, s) + caja(54, 28, 12, 14, 4, s)
      + `<path d="M38 44 C46 40 74 40 82 44 C90 47 90 56 87 66 L80 100 C80 108 82 114 83 124 L37 124 C38 114 40 108 40 100 L33 66 C30 56 30 47 38 44 Z" fill="${s}"/>`
      + trazo("M35 54 L25 88 L20 120", s, 11) + trazo("M85 54 L95 88 L100 120", s, 11)
      + trazo("M48 124 L45 176 L46 224", s, 17) + trazo("M72 124 L75 176 L74 224", s, 17) + trazo("M45 234 L40 238", s, 10) + trazo("M75 234 L80 238", s, 10);
    zonas.forEach((z, i) => (PUNTOS[z.key] || []).filter((p) => !p[2] || !z.lados.length || z.lados.includes(p[2])).forEach((p) => { d += punto(p[0], p[1], 13, C.ambar, 'fill-opacity="0.28"') + punto(p[0], p[1], 7.5, C.ambar) + texto(p[0], p[1] + 3.4, String(i + 1), "b", 9.5, C.tinta, "middle"); }));
    return d + "</g>";
  }

  function paginas(d) {
    const pags = []; let c = "", y = 0;
    const nueva = () => { if (c) pags.push(c); c = caja(0, 0, W, H, 0, C.fondo); y = 34; if (pags.length) { c += texto(M, y + 6, "Tu valoración", "s", 10, C.gris) + texto(W - M, y + 6, d.nombre, "s", 10, C.gris, "end"); y += 26; } };
    const cabe = (h) => { if (y + h > H - PIE) nueva(); };
    const titulo = (t, sigue) => { cabe(26 + (sigue || 0)); y += 8; c += texto(M, y + 14, t, "c", 19, C.tinta); y += 26; };
    // Camino hasta la revisión: en la primera página si cabe; si no, al final. Nunca sola en una página: la fecha ya sale arriba.
    let puesto = false;
    const camino = () => {
      if (!d.proxima || puesto) return;
      puesto = true; cabe(78);
      const x1 = M + 34, x2 = W - M - 34, yl = y + 34;
      c += caja(M, y, A, 78, 16, C.tinta) + `<path d="M${x1} ${yl} H${x2}" stroke="${C.tinta2}" stroke-width="5" stroke-linecap="round"/>` + punto(x1, yl, 8, C.claro) + punto((x1 + x2) / 2, yl, 5, C.verde) + punto(x2, yl, 8, C.ambar)
        + texto(x1 - 16, y + 62, `Valoración · ${d.fecha}`, "s", 10.5, C.blanco) + texto((x1 + x2) / 2, y + 62, "Entrenas y ajustamos", "r", 10.5, "#B9CBC2", "middle") + texto(x2 + 16, y + 62, `Revisión · ${d.proxima}`, "s", 10.5, C.blanco, "end");
      y += 90;
    };
    nueva();

    // Cabecera
    const nMov = d.movimientos.length, nBien = d.movimientos.filter((x) => x.bien).length, nOjo = nMov - nBien;
    const pila = d.nombre.trim().split(/\s+/)[0] || "";
    const obj = partir(d.objetivo || "Lo concretamos contigo.", "m", 13.5, nMov ? 330 : A, 5), alto = Math.max(212, 150 + obj.length * 18);
    c += `<path d="M0 0 H${W} V${alto - 26} Q${W} ${alto} ${W - 26} ${alto} H26 Q0 ${alto} 0 ${alto - 26} Z" fill="${C.tinta}"/>` + punto(W - 40, 20, 130, C.tinta2, 'fill-opacity="0.55"');
    if (logo) c += `<image x="${M}" y="28" width="104" height="31" href="${logo}" xlink:href="${logo}"/>`;
    c += texto(W - M, 40, d.fecha, "s", 11, C.blanco, "end") + texto(W - M, 54, d.servicio, "r", 10, "#B9CBC2", "end");
    c += texto(M, 108, pila ? `${pila}, así te mueves hoy` : "Así te mueves hoy", "c", ancho(`${pila}, así te mueves hoy`, "c", 32) > 340 ? 24 : 32, C.blanco);
    c += texto(M, 134, "Tu objetivo", "s", 10.5, C.claro) + parrafo(M, 153, obj, "m", 13.5, C.blanco, 18);
    if (nMov) {
      const cx = W - M - 58, cy = 136, r = 44, hueco = nBien && nOjo ? 19 : 0;
      c += punto(cx, cy, r, "none", `stroke="${C.tinta2}" stroke-width="10"`);
      if (!nOjo || !nBien) c += punto(cx, cy, r, "none", `stroke="${nOjo ? C.ambar : C.claro}" stroke-width="10"`);
      else { const g = 360 * nBien / nMov; c += arco(cx, cy, r, hueco / 2, g - hueco / 2, C.claro, 10) + arco(cx, cy, r, g + hueco / 2, 360 - hueco / 2, C.ambar, 10); }
      c += texto(cx, cy + 7, String(nMov), "c", 34, C.blanco, "middle") + texto(cx, cy + 21, nMov === 1 ? "movimiento" : "movimientos", "m", 9, "#B9CBC2", "middle");
    }
    y = alto + 14;
    if (d.prueba || d.borrador) { const t = [d.borrador && "Borrador: tu entrenador todavía lo está revisando", d.prueba && "Caso de prueba, datos inventados"].filter(Boolean).join(" · "); c += chip(M, y, t, C.ambarSuave, C.ambarTexto); y += 29; }

    // Tres cifras
    const cifras = [];
    if (nBien) cifras.push([C.claro, String(nBien), nBien === 1 ? "movimiento sin nada concreto que destacar" : "movimientos sin nada concreto que destacar"]);
    if (nOjo) cifras.push([C.ambar, String(nOjo), nOjo === 1 ? "movimiento en el que nos fijamos" : "movimientos en los que nos fijamos"]);
    if (d.proxima) cifras.push([C.verde, d.proxima, "próxima revisión" + (d.referente ? ` con ${d.referente}` : "")]);
    else if (d.referente) cifras.push([C.verde, d.referente, "tu profesional de referencia"]);
    if (cifras.length) {
      const w = (A - 10 * (cifras.length - 1)) / cifras.length;
      cifras.forEach(([col, v, l], i) => { const x = M + i * (w + 10); c += caja(x, y, w, 74, 14, C.blanco, C.linea) + punto(x + 18, y + 24, 4.5, col) + texto(x + 30, y + 31, partir(v, "c", 24, w - 40, 1)[0], "c", 24, C.tinta) + parrafo(x + 14, y + 49, partir(l, "r", 10, w - 26, 2), "r", 10, C.gris, 12.5); });
      y += 88;
    }
    if (d.mensaje) {
      let ls = partir(d.mensaje, "r", 12, A - 36), primero = true;
      while (ls.length) {
        cabe(Math.min(ls.length, 3) * 17 + 46);
        const n = Math.max(1, Math.min(ls.length, Math.floor((H - PIE - y - 44) / 17))), h = n * 17 + (primero ? 44 : 26);
        c += caja(M, y, A, h, 16, C.suave);
        if (primero) c += texto(M + 18, y + 24, d.referente ? `${d.referente} te cuenta` : "Lo que te queremos contar", "b", 12, C.tinta);
        c += parrafo(M + 18, y + (primero ? 44 : 22), ls.slice(0, n), "r", 12, C.tinta, 17);
        ls = ls.slice(n); primero = false; y += h + 14;
      }
    }

    // Cuerpo y barras
    const zonas = [...d.zonas].sort((a, b) => b.n - a.n);
    if (zonas.length) {
      const w1 = 262, w2 = A - w1 - 12;
      const nombres = zonas.map((z) => partir(z.nombre, "m", 10.5, 104)), h = Math.max(262, 60 + nombres.reduce((s, x) => s + x.length * 13 + 14, 0));
      cabe(h);
      c += caja(M, y, w1, h, 18, C.blanco, C.linea) + texto(M + 18, y + 26, "Dónde vamos a fijarnos", "b", 13, C.tinta) + cuerpo(M + 14, y + 42, zonas, .8) + texto(M + 62, y + h - 9, "Visto de espaldas", "r", 8, C.gris, "middle");
      let yy = y + 54;
      nombres.forEach((ls, i) => { c += punto(M + 132, yy - 3.5, 7.5, C.ambar) + texto(M + 132, yy - .3, String(i + 1), "b", 9, C.tinta, "middle") + parrafo(M + 146, yy, ls, "m", 10.5, C.tinta, 13); yy += ls.length * 13 + 14; });
      const x2 = M + w1 + 12, top = Math.max(3, ...zonas.map((z) => z.n)), hb = h - 124, col = (w2 - 28) / zonas.length, wb = Math.min(44, col - 7);
      c += caja(x2, y, w2, h, 18, C.tinta) + texto(x2 + 18, y + 26, "Lo que hemos observado", "b", 13, C.blanco) + texto(x2 + 18, y + 41, "Veces que lo hemos visto, por zona", "r", 9.5, "#B9CBC2");
      zonas.forEach((z, i) => { const x = x2 + 14 + i * col + (col - wb) / 2, y0 = y + 56, hh = Math.max(22, hb * z.n / top); c += caja(x, y0, wb, hb, 9, C.tinta2) + caja(x, y0 + hb - hh, wb, hh, 9, i ? C.verde : C.claro) + texto(x + wb / 2, y0 + hb - hh + 15, String(z.n), "b", 11, i ? C.blanco : C.tinta, "middle"); if (zonas.length > 4) c += punto(x + wb / 2, y0 + hb + 14, 8, C.ambar) + texto(x + wb / 2, y0 + hb + 17.3, String(i + 1), "b", 9.5, C.tinta, "middle"); else partir(CORTO[z.key] || z.nombre, "m", 9, col - 4, 3).forEach((t, k) => { c += texto(x + wb / 2, y0 + hb + 14 + k * 10.5, t, "m", 9, "#D9E5DF", "middle"); }); });
      c += texto(x2 + 18, y + h - 11, "Es un recuento, no una nota ni una medida.", "r", 8.5, "#B9CBC2");
      y += h + 12;
    }

    if (pags.length === 0 && y + 78 <= H - PIE) camino();

    // Movimientos
    if (nMov) {
      const w = (A - 20) / 3, fichas = d.movimientos.map((m) => { const t = m.bien ? ["Sin nada concreto que destacar"] : m.cosas.concat(m.molesta ? ["Notaste molestias"] : []); return { m, tit: partir(m.nombre, "b", 11, w - 66, 3), ls: t.flatMap((x) => partir(x, "r", 9.5, w - (t.length > 1 ? 35 : 26)).map((l, i) => [l, t.length > 1, !i])) }; });
      const filas = []; for (let i = 0; i < fichas.length; i += 3) filas.push(fichas.slice(i, i + 3));
      const altoF = (f) => Math.max(...f.map((x) => 66 + x.ls.length * 12)) + 6;
      titulo("Movimiento a movimiento", altoF(filas[0]));
      filas.forEach((f) => { const h = altoF(f); cabe(h); f.forEach((x, i) => { const x0 = M + i * (w + 10), ojo = !x.m.bien; c += caja(x0, y, w, h, 14, C.blanco, C.linea) + caja(x0 + 11, y + 11, 38, 38, 11, ojo ? C.ambarSuave : C.suave) + figura(x.m.id, x0 + 14, y + 14, 32, ojo ? C.ambarTexto : C.verde, ojo ? "#D9B071" : "#9CC4C0") + parrafo(x0 + 57, y + (x.tit.length > 2 ? 20 : x.tit.length > 1 ? 27 : 34), x.tit, "b", 11, C.tinta, 13) + x.ls.map(([l, lista, uno], k) => (lista && uno ? punto(x0 + 15.5, y + 62.8 + k * 12, 1.7, C.ambar) : "") + texto(x0 + (lista ? 22 : 13), y + 66 + k * 12, l, "r", 9.5, C.gris)).join(""); }); y += h + 10; });
    }

    // Plan
    titulo("Por dónde vamos a tirar", 44);
    const plan = d.trabajo.length ? d.trabajo : [d.borrador ? "Lo decidimos contigo cuando terminemos de revisar la valoración." : "Lo concretamos contigo."];
    plan.forEach((t, i) => { const ls = partir(t, "m", 12, A - 66), h = Math.max(42, ls.length * 16 + 24); cabe(h); c += caja(M, y, A, h, 14, C.blanco, C.linea) + punto(M + 24, y + h / 2, 12, C.tinta) + (d.trabajo.length ? texto(M + 24, y + h / 2 + 4.2, String(i + 1), "b", 12, C.blanco, "middle") : visto(M + 24, y + h / 2, C.blanco)) + parrafo(M + 48, y + h / 2 - (ls.length - 1) * 8 + 4.2, ls, "m", 12, C.tinta, 16); y += h + 8; });

    // Every Day Work, con la semana para ir marcando
    if (d.edw.length) {
      const dias = ["L", "M", "X", "J", "V", "S", "D"], wd = 7 * 23;
      const fil = d.edw.map((t) => { const ls = partir(t, "m", 11.5, A - wd - 46); return { ls, h: Math.max(32, ls.length * 14 + 16) }; });
      titulo("Tu trabajo del día a día", 44 + fil[0].h);
      let i = 0;
      while (i < fil.length) {
        cabe(40 + fil[i].h);
        let h = 34, n = i; while (n < fil.length && y + h + fil[n].h + 8 <= H - PIE) h += fil[n++].h;
        h += 8;
        c += caja(M, y, A, h, 16, C.blanco, C.linea) + texto(M + 18, y + 22, "Marca los días que lo hagas", "r", 10, C.gris);
        dias.forEach((x, k) => { c += texto(W - M - wd + k * 23 + 2, y + 22, x, "b", 10, C.gris, "middle"); });
        let yy = y + 34;
        for (; i < n; i++) { const f = fil[i]; c += `<path d="M${M + 18} ${n1(yy)} H${W - M - 14}" stroke="${C.linea}" stroke-width="0.8"/>` + parrafo(M + 18, yy + f.h / 2 - (f.ls.length - 1) * 7 + 4, f.ls, "m", 11.5, C.tinta, 14); dias.forEach((_, k) => { c += punto(W - M - wd + k * 23 + 2, yy + f.h / 2, 7.5, C.fondo, `stroke="#BFCEC7" stroke-width="1"`); }); yy += f.h; }
        y += h + 12;
      }
    }

    if (y + 78 <= H - PIE) camino();
    pags.push(c);
    return cerrar(pags, "Describe cómo te mueves hoy; no es un diagnóstico médico. Si algo te molesta, cuéntanoslo y lo miramos.");
  }
  const cerrar = (pags, nota) => pags.map((p, i) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Página ${i + 1} de ${pags.length}">${p}${texto(M, H - 28, nota, "r", 9, C.gris)}${texto(M, H - 15, "AXIS Health & Performance · theaxistraining.com", "s", 9, C.gris)}${texto(W - M, H - 15, `${i + 1} / ${pags.length}`, "r", 9, C.gris, "end")}</svg>`);

  // Informes del equipo (interno y de sala): el mismo aspecto, con cada apartado del texto en su tarjeta.
  function paginasEquipo({ titulo, nombre, detalle, texto: t, esTitulo }) {
    const pags = []; let c = "", y = 0;
    const cab = (primera) => { c = caja(0, 0, W, H, 0, C.fondo); if (!primera) { c += texto(M, 40, titulo, "s", 10, C.gris) + texto(W - M, 40, nombre, "s", 10, C.gris, "end"); y = 56; return; }
      c += `<path d="M0 0 H${W} V88 Q${W} 112 ${W - 24} 112 H24 Q0 112 0 88 Z" fill="${C.tinta}"/>` + (logo ? `<image x="${W - M - 88}" y="28" width="88" height="26" href="${logo}" xlink:href="${logo}"/>` : "") + texto(M, 50, partir(nombre, "c", 26, 400, 1)[0], "c", 26, C.blanco) + texto(M, 70, titulo, "s", 12, C.claro) + texto(M, 88, detalle, "r", 10.5, "#B9CBC2"); y = 126; };
    const secciones = []; let s = null;
    t.split("\n").forEach((l) => { if (esTitulo(l)) secciones.push(s = { tit: l, ls: [] }); else if (s && (l.trim() || s.ls.length)) s.ls.push(l); });
    cab(true);
    secciones.forEach(({ tit, ls }) => {
      while (ls.length && !ls[ls.length - 1].trim()) ls.pop();
      let filas = ls.flatMap((l) => { if (!l.trim()) return [{ h: 6 }]; const p = l.startsWith("- "), sang = p ? 12 : /^ {3}/.test(l) ? 12 : 0; return partir(p ? l.slice(2) : l, "r", 11, A - 32 - sang).map((x, i) => ({ h: 15, x, sang, p: p && !i, g: sang && !p, b: /^GM-\d+ [^:;]*$/.test(l) })); });
      let primero = true;
      while (filas.length) {
        const base = primero ? 40 : 22;
        if (y + base + Math.min(3, filas.length) * 15 > H - PIE) { pags.push(c); cab(false); }
        let h = base, n = 0; while (n < filas.length && (n === 0 || y + h + filas[n].h <= H - PIE)) h += filas[n++].h;
        c += caja(M, y, A, h, 14, C.blanco, C.linea);
        if (primero) c += texto(M + 16, y + 22, tit[0] + tit.slice(1).toLowerCase(), "b", 12.5, C.verde);
        let yy = y + (primero ? 41 : 21);
        filas.slice(0, n).forEach((f) => { if (f.p) c += punto(M + 19, yy - 3.6, 2.2, C.verde); if (f.x) c += texto(M + 16 + f.sang, yy, f.x, f.b ? "s" : "r", 11, f.g ? C.gris : C.tinta); yy += f.h; });
        filas = filas.slice(n); primero = false; y += h + 9;
      }
    });
    pags.push(c);
    return cerrar(pags, "Documento interno de AXIS con datos de salud. No lo compartas fuera del equipo.");
  }

  const aBase64 = (buf) => { const b = new Uint8Array(buf); let s = ""; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768)); return btoa(s); };
  const bajar = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`falta ${url}`); return r.arrayBuffer(); };
  const unaVez = (fn) => { let p = null; return () => p || (p = fn().catch((e) => { p = null; throw e; })); };
  // Las medidas del texto dependen de que las letras estén cargadas: se espera antes de dibujar.
  const letras = unaVez(async () => {
    await Promise.all(Object.values(LETRAS).map(([f, w]) => document.fonts.load(`${w} 12px "${f}"`, "Añó").catch(() => {})));
    // El logo se pinta ya sobre el verde de la cabecera: con transparencia, algunos lectores de PDF lo agrisan.
    try { const i = new Image(); i.src = "img/axis-logo-blanco.png"; await i.decode(); const l = document.createElement("canvas"), k = l.getContext("2d"); l.width = i.naturalWidth; l.height = i.naturalHeight; for (let v = 0; v < 6; v++) k.drawImage(i, 0, 0); k.globalCompositeOperation = "source-in"; k.fillStyle = C.blanco; k.fillRect(0, 0, l.width, l.height); k.globalCompositeOperation = "destination-over"; k.fillStyle = C.tinta; k.fillRect(0, 0, l.width, l.height); logo = l.toDataURL("image/png"); } catch (e) { logo = ""; }
    cargadas++;
  });
  const script = ([src, integrity]) => new Promise((ok, ko) => { const s = document.createElement("script"); s.src = src; s.integrity = integrity; s.crossOrigin = "anonymous"; s.onload = ok; s.onerror = () => { s.remove(); ko(new Error("no se ha podido cargar el creador de PDF; revisa la conexión")); }; document.head.appendChild(s); });
  const librerias = unaVez(async () => { for (const l of LIBS) await script(l); });
  const ttf = unaVez(async () => Promise.all(Object.entries(LETRAS).map(async ([k, l]) => [k, l[2] + ".ttf", aBase64(await bajar(`fuentes/${l[2]}.ttf`))])));

  async function crear(datos) {
    await letras(); await librerias();
    const fuentes = await ttf();
    const pdf = new window.jspdf.jsPDF({ unit: "pt", format: [W, H], compress: true });
    fuentes.forEach(([k, f, b]) => { pdf.addFileToVFS(f, b); pdf.addFont(f, "ax" + k, "normal"); });
    pdf.setProperties({ title: `Valoración de ${datos.nombre}`, author: "AXIS Health & Performance" });
    let hojas; enPdf = true; try { hojas = datos.texto ? paginasEquipo(datos) : paginas(datos); } finally { enPdf = false; }
    const taller = document.createElement("div"); taller.style.cssText = "position:absolute;left:-9999px;top:0"; document.body.appendChild(taller);
    try {
      for (let i = 0; i < hojas.length; i++) { if (i) pdf.addPage([W, H]); taller.innerHTML = hojas[i]; await window.svg2pdf.svg2pdf(taller.firstChild, pdf, { x: 0, y: 0, width: W, height: H }); }
    } finally { taller.remove(); }
    return pdf;
  }
  async function descargar(datos, nombre) { (await crear(datos)).save(nombre); }
  window.AxisValPdf = { paginas, letras, listas: () => cargadas, crear, descargar };
})();
