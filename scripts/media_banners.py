"""Generate both Media banners from real postal geometries.

Run: py scripts/media_banners.py (requires matplotlib and Pillow).
Fonts are bundled under assets/mona-sans and assets/source-serif-4 with
their OFL licenses.
"""
import io
import json
from pathlib import Path

import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.collections import PatchCollection
from matplotlib.path import Path as PlotPath
from matplotlib.patches import PathPatch
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / 'docs/assets/img'
SANS = ROOT / 'scripts/assets/mona-sans/MonaSans[wdth,wght].ttf'
SERIF = ROOT / 'scripts/assets/source-serif-4/SourceSerif4[opsz,wght].ttf'
SCALE = 2

# Media palette (chulapa/_sass/skins/media.scss).
INK = '#242424'
MUTED = '#757575'
WHITE = '#ffffff'
GREEN = '#1a8917'
SURFACE = '#f2f2f2'
EDGE = '#bdbdbd'


def font(serif, size, weight):
    face = ImageFont.truetype(str(SERIF if serif else SANS), size)
    # Mona Sans axes: width, weight. Source Serif 4 axes: weight, optical size.
    face.set_variation_by_axes([weight, min(60, max(8, size / SCALE))] if serif
                               else [100, weight])
    return face


def render(width, height, filename):
    features = json.loads((ROOT / 'docs/assets/data/cp-28.geojson').read_text())['features']
    fig = plt.figure(figsize=(width / 100, height / 100), dpi=100 * SCALE,
                     facecolor=WHITE)
    ax = fig.add_axes([.35, 0, .65, 1])
    patches, colors = [], []
    for feature in features:
        geometry = feature['geometry']
        polygons = ([geometry['coordinates']] if geometry['type'] == 'Polygon'
                    else geometry['coordinates'])
        for polygon in polygons:
            vertices, commands = [], []
            for ring in polygon:
                vertices.extend(ring)
                commands.extend([PlotPath.MOVETO] + [PlotPath.LINETO] * (len(ring) - 2)
                                + [PlotPath.CLOSEPOLY])
            patches.append(PathPatch(PlotPath(vertices, commands)))
            colors.append(GREEN if int(feature['properties']['COD_POSTAL']) % 7 == 0
                          else SURFACE)
    ax.add_collection(PatchCollection(patches, facecolors=colors,
                                      edgecolors=EDGE, linewidths=.38))
    ax.set_xlim(-4.02, -3.12)
    ax.set_ylim(40.16, 40.69)
    ax.set_aspect('auto')
    ax.axis('off')
    buffer = io.BytesIO()
    fig.savefig(buffer, format='png', dpi=100 * SCALE, facecolor=fig.get_facecolor())
    plt.close(fig)
    canvas = Image.open(buffer).convert('RGB')
    mask = Image.new('L', canvas.size)
    ramp = [round(255 * (1 - max(0, min(1, (x / canvas.width - .34) / .36))))
            for x in range(canvas.width)]
    mask.putdata(ramp * canvas.height)
    canvas = Image.composite(Image.new('RGB', canvas.size, WHITE), canvas, mask)
    draw = ImageDraw.Draw(canvas)
    ratio = width / 1280

    def text(x, y, value, size, color=INK, weight=400, serif=False):
        face = font(serif, round(size * ratio * SCALE), weight)
        draw.text((round(x * ratio * SCALE), round(y * height / 640 * SCALE)),
                  value, font=face, fill=color, anchor='lt')

    text(64, 66, 'DATOS ABIERTOS · GEOPACKAGE', 20, GREEN, 700)
    for y, line in zip((126, 218, 310), ('Códigos', 'postales', 'de España')):
        text(58, y, line, 84, weight=900)
    text(64, 430, 'Áreas postales estimadas', 29, serif=True)
    text(64, 470, 'a partir de datos abiertos', 29, serif=True)
    text(64, 565, 'Explora el mapa. Descarga los datos.', 20, weight=600)
    # A quiet opaque strip keeps the source credit readable over every polygon.
    draw.rectangle((round(width * .62 * SCALE), round(height * .94 * SCALE),
                    width * SCALE, height * SCALE), fill=WHITE)
    text(810, 607, 'CartoCiudad · Goerlich y Pérez Vázquez', 12, MUTED, 500)
    canvas = canvas.resize((width, height), Image.Resampling.LANCZOS)
    canvas.save(ASSETS / filename, quality=95, subsampling=0, optimize=True)
    print(f'{filename}: {canvas.size}')


if __name__ == '__main__':
    render(1280, 640, 'github-preview.jpg')
    render(1200, 630, 'social-preview.jpg')
