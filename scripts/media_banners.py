"""Generate both Laurel banners from real postal geometries.

Run: py scripts/media_banners.py (requires matplotlib and Pillow).
Open Sans is bundled under assets/open-sans with its OFL license.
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
SANS = ROOT / 'scripts/assets/open-sans/OpenSans[wdth,wght].ttf'
SCALE = 2

# Dark Laurel palette (chulapa2/_includes/skins/laurel.css).
INK = '#ffffff'
MUTED = '#b4cbd5'
BACKGROUND = '#003449'
LIME = '#a6ce39'
SURFACE = '#134f67'
EDGE = '#5c8090'


def font(size, weight):
    face = ImageFont.truetype(str(SANS), size)
    # Open Sans axes: weight (300-800), width.
    face.set_variation_by_axes([weight, 100])
    return face


def render(width, height, filename):
    features = json.loads((ROOT / 'docs/assets/data/cp-28.geojson').read_text())['features']
    fig = plt.figure(figsize=(width / 100, height / 100), dpi=100 * SCALE,
                     facecolor=BACKGROUND)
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
            colors.append(LIME if int(feature['properties']['COD_POSTAL']) % 7 == 0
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
    canvas = Image.composite(Image.new('RGB', canvas.size, BACKGROUND), canvas, mask)
    draw = ImageDraw.Draw(canvas)
    ratio = width / 1280

    def text(x, y, value, size, color=INK, weight=400):
        face = font(round(size * ratio * SCALE), weight)
        draw.text((round(x * ratio * SCALE), round(y * height / 640 * SCALE)),
                  value, font=face, fill=color, anchor='lt')

    text(64, 66, 'DATOS ABIERTOS · GEOPACKAGE', 20, LIME, 700)
    for y, line in zip((126, 218, 310), ('Códigos', 'postales', 'de España')):
        text(58, y, line, 84, weight=800)
    text(64, 430, 'Áreas postales estimadas', 29)
    text(64, 470, 'a partir de datos abiertos', 29)
    text(64, 565, 'Explora el mapa. Descarga los datos.', 20, weight=600)
    # A quiet opaque strip keeps the source credit readable over every polygon.
    draw.rectangle((round(width * .62 * SCALE), round(height * .94 * SCALE),
                    width * SCALE, height * SCALE), fill=BACKGROUND)
    text(810, 607, 'CartoCiudad · Goerlich y Pérez Vázquez', 12, MUTED, 500)
    canvas = canvas.resize((width, height), Image.Resampling.LANCZOS)
    canvas.save(ASSETS / filename, quality=95, subsampling=0, optimize=True)
    print(f'{filename}: {canvas.size}')


if __name__ == '__main__':
    render(1280, 640, 'github-preview.jpg')
    render(1200, 630, 'social-preview.jpg')
