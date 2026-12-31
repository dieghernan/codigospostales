const { test, expect } = require('@playwright/test');
const base = process.env.SITE_BASEURL ?? '/codigospostales';
const mapPath = `${base}/visor/mapa/`;

// The single search field takes a five-digit CP or an address.
const searchField = page => page.getByRole('searchbox', { name: 'Código postal o dirección', exact: true });

async function searchCode(page, code) {
  await searchField(page).fill(code);
  await searchField(page).press('Enter');
}

test('transitions hover fill and adjusts its opacity without losing selection', async ({ page }) => {
  await page.route('**/assets/js/visor.js*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: `
      const originalGeoJSON = L.geoJSON;
      L.geoJSON = (...args) => {
        const layer = originalGeoJSON(...args);
        window.testPostal = layer;
        return layer;
      };
    ` + await response.text() });
  });
  await page.goto(mapPath);
  await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready', { timeout: 45000 });
  await page.evaluate(() => {
    window.testArea = window.testPostal.getLayers()[0];
    window.testArea.fire('mouseover');
  });
  await expect.poll(() => page.evaluate(() => window.testArea.options.fillColor)).toBe('#58a879');
  await page.evaluate(() => { window.testArea.fire('mouseout'); });
  await expect.poll(() => page.evaluate(() => window.testArea.options.fillColor)).toBe('#2e8b57');
  await page.evaluate(() => {
    window.testArea.fire('mouseover');
    window.testArea.fire('click');
    window.testArea.fire('mouseout');
  });
  await expect.poll(() => page.evaluate(() => window.testArea.options.fillColor)).toBe('#ffc017');
  await expect(page.locator('.leaflet-popup-content')).toContainText('Código postal');
  const opacity = page.getByRole('slider', { name: 'Opacidad de las áreas' });
  await expect(opacity).toHaveValue('20');
  await opacity.press('Home');
  await expect(opacity).toHaveAttribute('aria-valuetext', '0 %');
  expect(await page.evaluate(() => {
    const { fillOpacity, color, weight, dashArray } = window.testArea.options;
    return { fillOpacity, color, weight, dashArray };
  })).toEqual({ fillOpacity: 0, color: '#242424', weight: 4, dashArray: null });
  await opacity.press('ArrowRight');
  await expect(opacity).toHaveValue('5');
  const layer = page.getByRole('checkbox', { name: 'Códigos postales estimados' });
  await layer.uncheck();
  await expect(opacity).toBeDisabled();
  await layer.check();
  await expect(opacity).toBeEnabled();
  await expect(opacity).toHaveValue('5');
});

for (const width of [390, 1280]) {
  test(`closes and reopens the shared link at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(mapPath);
    await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready');
    const share = page.getByRole('button', { name: 'Copiar enlace', exact: true });
    const close = page.getByRole('button', { name: 'Cerrar enlace compartido', exact: true });
    await share.click();
    await expect(close).toBeVisible();
    await expect(close).toBeInViewport();
    await close.click();
    await expect(page.locator('#share-url')).toBeHidden();
    await expect(page.locator('#share-status')).toBeEmpty();
    await expect(share).toBeFocused();
    await share.click();
    await expect(page.locator('#share-url')).toBeVisible();
    await close.press('Escape');
    await expect(page.locator('#share-panel')).toBeHidden();
    await expect(share).toBeFocused();
  });
}

async function locateMadridAddress(page) {
  await page.route('**/geocoder/candidates?*', route => route.fulfill({
    json: [{ address: 'CALLE MAYOR 1, Madrid', postalCode: '28013', lat: 40.415, lng: -3.707 }]
  }));
  await page.goto(mapPath);
  await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready', { timeout: 45000 });
  await searchField(page).fill('Calle Mayor 1, Madrid');
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  await page.getByRole('button', { name: 'CALLE MAYOR 1, Madrid · 28013', exact: true }).click();
  await expect(page.locator('#address-status')).toContainText('Dirección localizada.');
}

test('confirms a copied link in a card that leaves the desktop toolbar untouched', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.goto(mapPath);
  await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready', { timeout: 45000 });
  const toolbar = page.locator('.postal-map-actions');
  const before = await toolbar.boundingBox();
  const share = page.getByRole('button', { name: 'Copiar enlace', exact: true });
  await share.click();
  await expect(page.locator('#share-status')).toHaveText('Enlace copiado. No incluye direcciones buscadas.');
  await expect(page.locator('#share-url')).toBeHidden();
  await expect(share.locator('.bi')).toHaveClass(/bi-check-lg/);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/#prefix=08&/);
  // The card floats under the button: the toolbar keeps its size.
  const after = await toolbar.boundingBox();
  expect(after.height).toBeCloseTo(before.height, 0);
  const card = await page.locator('#share-panel').boundingBox();
  const button = await share.boundingBox();
  expect(card.y).toBeGreaterThanOrEqual(button.y + button.height);
  expect(card.x + card.width).toBeLessThanOrEqual(1100);
  await expect(page.locator('#share-panel')).toBeHidden({ timeout: 6000 });
  await expect(share.locator('.bi')).toHaveClass(/bi-link-45deg/);
});

test('loads areas, finds a CP and restores a shared view', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(mapPath);
  await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready', { timeout: 45000 });
  await expect(page.locator('#postal-map canvas')).toBeVisible();
  await searchCode(page, '28013');
  await expect(page.locator('#address-status')).toHaveText('CP 28013: área estimada seleccionada.');
  await expect(page.locator('#postal-prefix')).toHaveValue('28');
  await expect(page).toHaveURL(/cp=28013/);
  // A typed code is already known: it is highlighted without a popup.
  await expect(page.locator('.leaflet-popup')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('#postal-code-status')).toHaveText('CP 28013: área estimada seleccionada.');
  await expect(page.locator('#postal-prefix')).toHaveValue('28');
  expect(errors).toEqual([]);
});

test('explains that a missing area does not mean a CP does not exist', async ({ page }) => {
  await page.goto(mapPath);
  await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready', { timeout: 45000 });
  await searchCode(page, '08000');
  await expect(page.locator('#address-status')).toContainText('no está en las áreas publicadas');
});

test('asks for five digits when a numeric query is too short', async ({ page }) => {
  await page.goto(mapPath);
  await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready', { timeout: 45000 });
  await searchCode(page, '0800');
  await expect(page.locator('#address-status')).toHaveText('Un código postal tiene cinco dígitos.');
});

test('retains the previous areas when a prefix download fails', async ({ page }) => {
  await page.goto(mapPath);
  await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready', { timeout: 45000 });
  await page.route('**/cp-28.geojson', route => route.fulfill({ status: 503, body: '' }));
  await page.locator('#postal-prefix').selectOption('28');
  await expect(page.locator('#map-status')).toContainText('Se mantiene el dominio 08xxx');
  await expect(page.locator('#postal-prefix')).toHaveValue('08');
  await expect(page.locator('#map-loading')).toBeHidden();
  await expect(page.locator('#postal-map')).toHaveAttribute('aria-busy', 'false');
});

test('shares the view without the searched address or marker', async ({ page }) => {
  await page.route('**/geocoder/candidates?*', route => route.fulfill({
    json: [{ address: 'CALLE MAYOR 1, Madrid', postalCode: '28013', lat: 40.415, lng: -3.707 }]
  }));
  await page.goto(mapPath);
  await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready', { timeout: 45000 });
  await searchField(page).fill('Calle Mayor 1, Madrid');
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  await page.getByRole('button', { name: 'CALLE MAYOR 1, Madrid · 28013', exact: true }).click();
  await expect(page.locator('#address-status')).toContainText('Dirección localizada.');
  await page.getByRole('button', { name: 'Copiar enlace', exact: true }).click();
  await expect(page.locator('#share-url')).toHaveValue(/#prefix=28&lat=[^&]+&lng=[^&]+&zoom=16$/);
  await page.reload();
  await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready');
  await expect(page.locator('.leaflet-marker-icon')).toHaveCount(0);
  await expect(searchField(page)).toHaveValue('');
});

for (const code of ['28013', '08001']) {
  test(`removes the address marker when searching for CP ${code}`, async ({ page }) => {
    await locateMadridAddress(page);
    await expect(page.locator('.leaflet-marker-icon')).toHaveCount(1);
    await searchCode(page, code);
    await expect(page.locator('.leaflet-marker-icon')).toHaveCount(0);
    await expect(page.locator('#address-status')).toHaveText(`CP ${code}: área estimada seleccionada.`);
    await expect(page.locator('#address-results')).toBeHidden();
  });
}

test('removes the address marker when changing the prefix filter', async ({ page }) => {
  await locateMadridAddress(page);
  await expect(page.locator('.leaflet-marker-icon')).toHaveCount(1);
  await page.locator('#postal-prefix').selectOption('08');
  await expect(page.locator('.leaflet-marker-icon')).toHaveCount(0);
  await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready');
  await expect(page.locator('#address-status')).toBeEmpty();
});

test('removes the previous marker even when a new address search finds nothing', async ({ page }) => {
  await locateMadridAddress(page);
  await expect(page.locator('.leaflet-marker-icon')).toHaveCount(1);
  await page.route('**/geocoder/candidates?*', route => route.fulfill({ json: [] }));
  await searchField(page).fill('Nueva dirección');
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  await expect(page.locator('.leaflet-marker-icon')).toHaveCount(0);
  await expect(page.locator('#address-status')).toContainText('No se han encontrado direcciones.');
});

test('cancels a pending address prefix load when a CP search takes over', async ({ page }) => {
  await page.route('**/geocoder/candidates?*', route => route.fulfill({
    json: [{ address: 'CALLE MAYOR 1, Madrid', postalCode: '28013', lat: 40.415, lng: -3.707 }]
  }));
  await page.goto(mapPath);
  await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready', { timeout: 45000 });
  let holdPrefix;
  const prefixRequested = new Promise(resolve => { holdPrefix = resolve; });
  await page.route('**/cp-28.geojson', () => { holdPrefix(); });
  await searchField(page).fill('Calle Mayor 1, Madrid');
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  await page.getByRole('button', { name: 'CALLE MAYOR 1, Madrid · 28013', exact: true }).click();
  await prefixRequested;
  const cancelled = page.waitForEvent('requestfailed', {
    predicate: request => request.url().endsWith('/cp-28.geojson')
  });
  await searchCode(page, '08001');
  await cancelled;
  await expect(page.locator('#address-status')).toHaveText('CP 08001: área estimada seleccionada.');
  await expect(page.locator('#postal-prefix')).toHaveValue('08');
  await expect(page.locator('.leaflet-marker-icon')).toHaveCount(0);
  await expect(page.locator('#map-loading')).toBeHidden();
});

test('shows the map early on mobile and keeps controls within the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${base}/visor/`);
  const frame = page.locator('iframe.postal-map-frame');
  await expect(frame).toBeVisible();
  expect((await frame.boundingBox()).y).toBeLessThan(600);
  await page.goto(mapPath);
  await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready', { timeout: 45000 });
  const dimensions = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth }));
  expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.width);
  const map = await page.locator('#postal-map').boundingBox();
  expect(map.height).toBeGreaterThanOrEqual(844 * 0.65);
  const bar = page.getByRole('navigation', { name: 'Herramientas del visor' });
  await expect(bar.getByRole('button')).toHaveCount(3);
  await expect(searchField(page)).toBeHidden();
  await bar.getByRole('button', { name: 'Buscar', exact: true }).click();
  await expect(searchField(page)).toBeFocused();
});

for (const width of [320, 390]) {
  test(`keeps the open legend within a ${width}px mobile viewport`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(mapPath);
    await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready', { timeout: 45000 });
    await page.getByRole('button', { name: 'Información', exact: true }).click();
    const legend = await page.locator('#postal-mobile-tools').boundingBox();
    expect(legend.x).toBeGreaterThanOrEqual(0);
    expect(legend.x + legend.width).toBeLessThanOrEqual(width);
    const documentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(documentWidth).toBeLessThanOrEqual(width);
  });

  test(`keeps prefix help readable within a ${width}px mobile panel`, async ({ page }) => {
    await page.setViewportSize({ width, height: 568 });
    await page.goto(mapPath);
    await page.getByRole('button', { name: 'Explorar', exact: true }).click();
    const help = page.locator('#postal-prefix-help');
    await expect(help).toBeVisible();
    const bounds = await help.boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    const dimensions = await help.evaluate(element => ({ scroll: element.scrollWidth, width: element.clientWidth }));
    expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.width);
    const documentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(documentWidth).toBeLessThanOrEqual(width);
  });
}

test('the desktop search field stays on the map and its button clears it', async ({ page }) => {
  await page.goto(mapPath);
  const panel = page.getByRole('region', { name: 'Buscar código postal o dirección' });
  const field = searchField(page);
  await expect(field).toBeVisible();
  const zoom = await page.locator('.leaflet-control-zoom').boundingBox();
  const search = await panel.boundingBox();
  expect(search.y + search.height).toBeLessThanOrEqual(zoom.y);
  await field.fill('Calle Mayor');
  const clear = page.getByRole('button', { name: 'Borrar búsqueda', exact: true });
  await clear.click();
  await expect(field).toHaveValue('');
  await expect(field).toBeFocused();
  await field.press('Escape');
  await expect(field).toBeVisible();
});

for (const width of [768, 1023, 1024, 1279, 1280]) {
  test(`keeps the desktop controls apart at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(mapPath);
    await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready');
    const count = await page.locator('#map-status').boundingBox();
    const list = await page.locator('.postal-code-browser summary').boundingBox();
    const legend = await page.locator('.postal-legend summary').boundingBox();
    expect(count.x + count.width).toBeLessThanOrEqual(list.x);
    expect(legend.x + legend.width).toBeLessThanOrEqual(width);
  });
}

for (const width of [390, 768, 1280]) {
  test(`starts again from the initial view at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`${mapPath}#prefix=28&lat=40.4&lng=-3.7&zoom=12`);
    await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready');
    await page.locator('#postal-prefix').evaluate(element => {
      element.value = '46';
      element.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect(page).toHaveURL(/prefix=46/);
    if (width < 768) await page.getByRole('button', { name: 'Explorar', exact: true }).click();
    const reset = page.getByRole('button', { name: 'Empezar de nuevo' });
    await expect(reset).toBeVisible();
    await Promise.all([page.waitForEvent('load'), reset.click()]);
    await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready');
    await expect(page.locator('#postal-prefix')).toHaveValue('08');
    expect(page.url()).not.toContain('prefix=46');
  });
}

test('shows the prefix explanation next to the selector', async ({ page }) => {
  await page.goto(mapPath);
  await expect(page.locator('#postal-prefix-help')).toBeVisible();
  await expect(page.locator('#postal-prefix')).toHaveAttribute('aria-describedby', /postal-prefix-help/);
});

test('closes the legend when clicking outside it', async ({ page }) => {
  await page.goto(mapPath);
  await page.locator('.postal-legend summary').click();
  await expect(page.locator('.postal-legend-content')).toBeVisible();
  await searchField(page).click();
  await expect(page.locator('.postal-legend-content')).toBeHidden();
});

test('shows a loading state until a new prefix has finished downloading', async ({ page }) => {
  await page.goto(mapPath);
  await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready', { timeout: 45000 });
  let releaseDownload;
  const downloadHeld = new Promise(resolve => { releaseDownload = resolve; });
  await page.route('**/cp-28.geojson', async route => {
    await downloadHeld;
    await route.continue();
  });
  await page.locator('#postal-prefix').selectOption('28');
  await expect(page.locator('#map-loading')).toBeVisible();
  await expect(page.locator('#postal-map')).toHaveAttribute('aria-busy', 'true');
  releaseDownload();
  await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready');
  await expect(page.locator('#map-loading')).toBeHidden();
  await expect(page.locator('#postal-map')).toHaveAttribute('aria-busy', 'false');
});

for (const width of [390, 767, 768, 1280]) {
  test(`sets the initial Leaflet layer state and allows folding at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(mapPath);
    const layers = page.getByRole('button', { name: 'Capas', exact: true });
    const fold = page.getByRole('button', { name: 'Cerrar capas', exact: true });
    const control = page.locator('#postal-map .leaflet-control-layers');
    const pnoa = control.getByRole('radio', { name: 'PNOA' });
    const toolbar = page.getByRole('navigation', { name: 'Herramientas del visor' });
    if (width < 768) {
      await expect(toolbar).toBeVisible();
      await expect(pnoa).toBeHidden();
      await layers.click();
    } else {
      await expect(toolbar).toBeHidden();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await expect(pnoa).toBeVisible();
    await expect(control.getByRole('heading', { name: 'Capas del mapa' })).toBeVisible();
    await expect(control.locator('.leaflet-control-layers-list')).toHaveAttribute('aria-labelledby', 'postal-layer-title');
    await pnoa.check();
    await page.locator('#postal-map').click({ position: { x: 120, y: 460 } });
    await expect(pnoa).toBeChecked();
    await fold.click();
    await expect(control).not.toHaveClass(/leaflet-control-layers-expanded/);
    await expect(layers).toBeFocused();
    await layers.hover();
    await expect(control).not.toHaveClass(/leaflet-control-layers-expanded/);
    await layers.press('Space');
    await expect(pnoa).toBeChecked();
    await fold.press('Escape');
    await expect(control).not.toHaveClass(/leaflet-control-layers-expanded/);
    await expect(layers).toBeFocused();
  });
}

test('closes the legend drawer with Escape and returns focus to its trigger', async ({ page }) => {
  await page.goto(mapPath);
  const trigger = page.locator('.postal-legend summary');
  // Its icon is enough: the theme's disclosure arrow stays out.
  expect(await trigger.evaluate(node => getComputedStyle(node, '::before').display)).toBe('none');
  await trigger.click();
  await page.getByRole('button', { name: 'Cerrar leyenda', exact: true }).press('Escape');
  await expect(page.locator('.postal-legend-content')).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('clears CP search loading feedback when the download fails', async ({ page }) => {
  await page.goto(mapPath);
  await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready', { timeout: 45000 });
  let releaseDownload;
  const held = new Promise(resolve => { releaseDownload = resolve; });
  await page.route('**/cp-28.geojson', async route => {
    await held;
    await route.fulfill({ status: 503, body: '' });
  });
  await searchCode(page, '28013');
  await expect(page.locator('#map-loading')).toBeVisible();
  await expect(page.locator('#postal-map')).toHaveAttribute('aria-busy', 'true');
  releaseDownload();
  await expect(page.locator('#address-status')).toContainText('No se ha completado la búsqueda.');
  await expect(page.locator('#map-loading')).toBeHidden();
  await expect(page.locator('#postal-map')).toHaveAttribute('aria-busy', 'false');
});

test('keeps the desktop legend clear of map controls and attribution', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await page.goto(mapPath);
  await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready', { timeout: 45000 });
  await page.locator('.postal-legend summary').click();
  const overlaps = await page.locator('.postal-legend-content').evaluate(panel => {
    const legend = panel.getBoundingClientRect();
    return ['.leaflet-control-zoom', '.leaflet-control-layers', '.leaflet-control-attribution'].filter(selector => {
      const rect = document.querySelector(selector).getBoundingClientRect();
      return legend.left < rect.right && legend.right > rect.left && legend.top < rect.bottom && legend.bottom > rect.top;
    });
  });
  expect(overlaps).toEqual([]);
  // The panel is as tall as its content, not as tall as the map.
  const fit = await page.locator('.postal-legend-content').evaluate(panel => ({
    overflow: panel.scrollHeight - panel.clientHeight,
    share: panel.getBoundingClientRect().height / document.getElementById('postal-map').getBoundingClientRect().height
  }));
  expect(fit.overflow).toBeLessThanOrEqual(1);
  expect(fit.share).toBeLessThan(0.75);
  await page.getByRole('button', { name: 'Capas', exact: true }).click();
  await expect(page.locator('.postal-legend-content')).toBeHidden();
  await expect(page.getByRole('radio', { name: 'PNOA' })).toBeVisible();
});

test('mobile information is separate from the native layer control and preserves state', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(mapPath);
  await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready');
  const bar = page.getByRole('navigation', { name: 'Herramientas del visor' });
  await expect(bar).toHaveCSS('font-family', /Open Sans/);
  const search = bar.getByRole('button', { name: 'Buscar' });
  const info = bar.getByRole('button', { name: 'Información' });
  await search.click();
  const field = searchField(page);
  await field.fill('08001');
  await info.click();
  await expect(search).toHaveAttribute('aria-expanded', 'false');
  await expect(field).toBeHidden();
  const dialog = page.getByRole('dialog', { name: 'Información' });
  // The sheet's title names the legend, so its own heading stays hidden.
  await expect(dialog.getByRole('heading', { name: 'Información', exact: true })).toBeVisible();
  await expect(dialog.getByText('Áreas estimadas del proyecto')).toBeVisible();
  await expect(dialog.getByRole('radio')).toHaveCount(0);
  const panel = await dialog.boundingBox();
  // The sheet runs from edge to edge and rests on the bottom bar.
  const tools = await bar.boundingBox();
  expect(panel.x).toBeCloseTo(0, 0);
  expect(panel.width).toBeCloseTo(390, 0);
  expect(Math.abs(panel.y + panel.height - tools.y)).toBeLessThanOrEqual(1);
  await dialog.getByRole('button', { name: 'Cerrar panel' }).press('Escape');
  await expect(dialog).toBeHidden();
  await expect(info).toBeFocused();

  const layers = page.locator('#postal-map .leaflet-control-layers');
  await layers.getByRole('button', { name: 'Capas' }).press('Space');
  const pnoa = layers.getByRole('radio', { name: 'PNOA' });
  await pnoa.hover();
  await pnoa.click();
  await expect(pnoa).toBeChecked();
  await page.keyboard.press('Escape');
  await search.click();
  await expect(field).toHaveValue('08001');
  await page.setViewportSize({ width: 1280, height: 844 });
  await expect(bar).toBeHidden();
  await expect(field).toBeVisible();
  await expect(field).toHaveValue('08001');
  await expect(layers.getByRole('radio', { name: 'PNOA' })).toBeChecked();
});

test('closes the mobile Explore sheet when a prefix is chosen and keeps field rings unclipped', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(mapPath);
  await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready');
  const explore = page.getByRole('navigation', { name: 'Herramientas del visor' }).getByRole('button', { name: 'Explorar' });
  await explore.click();
  const dialog = page.getByRole('dialog', { name: 'Explorar' });
  const filter = dialog.getByRole('searchbox');
  await filter.focus();
  // The ring sits inside the field, so the sheet's scrolling list cannot clip it.
  await expect(filter).toHaveCSS('outline-offset', '-2px');
  await page.locator('#postal-prefix').selectOption('28');
  await expect(dialog).toBeHidden();
  await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready');
});

test('folds the map credits into one line on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(mapPath);
  await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready', { timeout: 45000 });
  const credits = page.locator('.leaflet-control-attribution');
  const folded = (await credits.boundingBox()).height;
  expect(folded).toBeLessThan(24);
  const toggle = page.getByRole('button', { name: 'Mostrar créditos del mapa', exact: true });
  await toggle.click();
  await expect(page.getByRole('button', { name: 'Ocultar créditos del mapa', exact: true })).toHaveAttribute('aria-expanded', 'true');
  expect((await credits.boundingBox()).height).toBeGreaterThan(folded);
  await page.getByRole('button', { name: 'Ocultar créditos del mapa' }).click();
  await credits.getByRole('link', { name: 'Leaflet' }).focus();
  await expect(page.locator('.postal-credits-toggle')).toHaveAttribute('aria-expanded', 'true');
  await expect(credits.getByRole('link', { name: 'Leaflet' })).toBeVisible();
});

test('keeps the active mobile address search above a reduced visual viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(mapPath);
  const launcher = page.getByRole('navigation', { name: 'Herramientas del visor' })
    .getByRole('button', { name: 'Buscar', exact: true });
  await launcher.click();
  const panel = page.getByRole('region', { name: 'Buscar código postal o dirección' });
  const field = searchField(page);
  await expect(field).toBeFocused();
  await page.evaluate(() => {
    Object.defineProperty(visualViewport, 'height', { value: 500 });
    visualViewport.dispatchEvent(new Event('resize'));
  });
  const bounds = await panel.boundingBox();
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(501);
  await field.press('Escape');
  await expect(panel).toBeHidden();
  await expect(launcher).toBeFocused();
});

test('distinguishes polygon hover from selection and restores each on mouseout', async ({ page }) => {
  await page.route('**/cp-08.geojson', route => route.fulfill({ json: {
    type: 'FeatureCollection', features: [{ type: 'Feature', properties: { COD_POSTAL: '08001' },
      geometry: { type: 'Polygon', coordinates: [[[2, 41], [2.02, 41], [2.02, 41.02], [2, 41.02], [2, 41]]] } }]
  } }));
  await page.goto(mapPath);
  await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready', { timeout: 45000 });
  const canvas = page.locator('#postal-map canvas');
  const centerPixel = () => canvas.evaluate(element => Array.from(element.getContext('2d').getImageData(
    Math.floor(element.width / 2), Math.floor(element.height / 2), 1, 1
  ).data));
  await expect.poll(async () => (await centerPixel())[3]).toBeGreaterThan(0);
  const normal = await centerPixel();
  const map = page.locator('#postal-map');
  const box = await map.boundingBox();
  const position = { x: box.width / 2, y: box.height / 2 };
  await map.hover({ position });
  await expect.poll(centerPixel).not.toEqual(normal);
  const hover = await centerPixel();
  await page.locator('#postal-prefix').hover();
  await expect.poll(centerPixel).toEqual(normal);
  await map.click({ position });
  await expect(page.locator('#postal-code-status')).toHaveText('CP 08001: área estimada seleccionada.');
  await expect.poll(centerPixel).not.toEqual(hover);
  const selected = await centerPixel();
  await page.locator('#postal-prefix').hover();
  await expect.poll(centerPixel).toEqual(selected);
});

for (const width of [850, 1280]) {
  test(`aligns desktop postal controls in one row at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(mapPath);
    await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready', { timeout: 45000 });
    const boxes = await page.locator('#postal-prefix, .postal-code-browser > summary, #share-view, .postal-legend > summary').evaluateAll(elements => elements.map(element => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height, center: y + height / 2 };
    }));
    expect(boxes).toHaveLength(4);
    for (const box of boxes) {
      expect(Math.abs(box.center - boxes[0].center)).toBeLessThanOrEqual(2);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
  });
}

test('aligns the desktop toolbar with the navbar container', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(mapPath);
  const navbar = await page.locator('.chulapa-navbar > div').boundingBox();
  const toolbar = await page.locator('.postal-map-actions').boundingBox();
  expect(Math.abs(toolbar.x - navbar.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(toolbar.width - navbar.width)).toBeLessThanOrEqual(1);
});

test('resolves a CartoCiudad candidate without coordinates through find', async ({ page }) => {
  await page.route('**/geocoder/candidates?*', route => route.fulfill({
    json: [{ address: 'Calle Mayor 1, Madrid', id: 12, type: 'portal' }]
  }));
  await page.route('**/geocoder/find?*', route => route.fulfill({
    json: { lat: 40.415, lng: -3.707, postalCode: '28013' }
  }));
  await page.goto(mapPath);
  await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready');
  await searchField(page).fill('Calle Mayor 1, Madrid');
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  await page.getByRole('button', { name: 'Calle Mayor 1, Madrid', exact: true }).click();
  await expect(page.locator('#postal-prefix')).toHaveValue('28');
  await expect(page.locator('.leaflet-popup-content')).toContainText('CP 28013');
});

test('the embed leaves out the navbar and opens the full map in the parent window', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${base}/visor/`);
  const frame = page.frameLocator('iframe.postal-map-frame');
  await expect(frame.getByRole('navigation', { name: 'Principal' })).toHaveCount(0);
  await frame.getByRole('link', { name: 'Abrir el mapa a toda ventana' }).click();
  await expect(page).toHaveURL(new RegExp(`${base}/visor/mapa/`));
  await expect(page.getByRole('navigation', { name: 'Principal' })).toBeVisible();
});

test('the skip link in the embed keeps keyboard focus inside the map', async ({ page }) => {
  await page.goto(`${base}/visor/`);
  const frame = page.frameLocator('iframe.postal-map-frame');
  await frame.getByRole('link', { name: 'Saltar al contenido' }).press('Enter');
  await expect(frame.locator('#viewer-content')).toBeFocused();
  await expect(page).toHaveURL(`${base}/visor/`);
});

test('returns keyboard focus to the address field after choosing a result', async ({ page }) => {
  await page.route('**/geocoder/candidates?*', route => route.fulfill({
    json: [{ address: 'CALLE MAYOR 1, Madrid', postalCode: '28013', lat: 40.415, lng: -3.707 }]
  }));
  await page.goto(mapPath);
  await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready', { timeout: 45000 });
  await searchField(page).fill('Calle Mayor 1, Madrid');
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  await page.getByRole('button', { name: 'CALLE MAYOR 1, Madrid · 28013', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#address-status')).toContainText('CP 28013 (CartoCiudad)');
  await expect(page.locator('#address-query')).toBeFocused();
});

test('explores and selects a CP from the filterable list of buttons', async ({ page }) => {
  await page.goto(mapPath);
  await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready', { timeout: 45000 });
  await expect(page.locator('#code-list button')).toHaveCount(0);
  await page.locator('.postal-code-browser > summary').focus();
  await page.keyboard.press('Enter');
  const filter = page.getByRole('searchbox', { name: 'Filtrar códigos del prefijo' });
  await filter.fill('0800');
  const codes = page.getByRole('list', { name: 'Códigos disponibles' }).getByRole('button');
  await expect(codes).toHaveCount(9);
  await codes.filter({ hasText: '08003' }).click();
  await expect(page.locator('#postal-code-status')).toHaveText('CP 08003: área estimada seleccionada.');
  await expect(page.locator('.postal-code-browser > summary')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(codes.filter({ hasText: '08003' })).toHaveAttribute('aria-current', 'true');
  // Enter in the filter selects the first code that matches.
  await filter.fill('08001');
  await filter.press('Enter');
  await expect(page.locator('#postal-code-status')).toHaveText('CP 08001: área estimada seleccionada.');
  await page.keyboard.press('Enter');
  await filter.fill('99999');
  await expect(codes).toHaveCount(0);
  await expect(page.locator('#code-list-status')).toHaveText('0 CP disponibles.');
  await page.keyboard.press('Escape');
  await expect(page.locator('.postal-code-browser > summary')).toBeFocused();
  await expect(page.locator('#code-list')).toBeHidden();
});

test('keeps the embedded desktop map within the standard page layout', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${base}/ejemplos/`);
  const standard = await page.getByRole('main').locator('article').boundingBox();
  await page.goto(`${base}/visor/`);
  const content = await page.getByRole('main').locator('article').boundingBox();
  const frame = await page.locator('iframe.postal-map-frame').boundingBox();
  expect(Math.abs(content.width - standard.width)).toBeLessThan(2);
  expect(Math.abs(content.x - standard.x)).toBeLessThan(2);
  expect(frame.width).toBeLessThanOrEqual(content.width);
});

test('keeps the CP list reachable in a narrow embedded map', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto(`${base}/visor/`);
  const frame = page.frameLocator('iframe.postal-map-frame');
  const explore = frame.getByRole('button', { name: 'Explorar', exact: true });
  await explore.click();
  const panel = frame.getByRole('dialog', { name: 'Explorar' });
  await expect(panel.getByRole('combobox', { name: 'Prefijo postal' })).toBeEnabled();
  const code = panel.getByRole('list', { name: 'Códigos disponibles' }).getByRole('button').first();
  await code.scrollIntoViewIfNeeded();
  await expect(code).toBeInViewport();
  await code.click();
  await expect(panel).toBeHidden();
  await expect(explore).toBeFocused();
  await expect(frame.locator('.leaflet-popup')).toHaveCount(0);
});

test('shows startup feedback while the prefix catalogue is pending and clears it on failure', async ({ page }) => {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/prefijos.json', async route => {
    await held;
    await route.fulfill({ status: 503, body: '' });
  });
  await page.goto(mapPath);
  await expect(page.locator('#map-loading')).toBeVisible();
  await expect(page.locator('#map-loading-text')).toHaveText('Cargando catálogo de prefijos…');
  const bounds = await page.locator('#postal-map').boundingBox();
  expect(bounds.height).toBeGreaterThan(400);
  release();
  await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'error');
  await expect(page.locator('#map-loading')).toBeHidden();
  await expect(page.locator('#postal-map')).toHaveAttribute('aria-busy', 'false');
});

const transparentTile = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');

for (const failed of [false, true]) {
  test(`finishes background loading feedback when tiles ${failed ? 'fail' : 'load'}`, async ({ page }) => {
    let release;
    const held = new Promise(resolve => { release = resolve; });
    await page.route('**/direcciones-ccpp?**', route => route.fulfill({ contentType: 'image/png', body: transparentTile }));
    await page.route('**/wmts/ign-base?**', async route => {
      await held;
      await route.fulfill(failed
        ? { status: 503, body: '' }
        : { contentType: 'image/png', body: transparentTile });
    });
    await page.goto(mapPath, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready', { timeout: 45000 });
    await expect(page.locator('#map-loading')).toBeHidden();
    await expect(page.locator('#map-background-status')).toHaveAttribute('data-state', 'loading');
    await expect(page.locator('#map-background-text')).toHaveText('Cargando el fondo cartográfico…');
    release();
    if (failed) {
      await expect(page.locator('#map-background-status')).toHaveAttribute('data-state', 'error');
      await expect(page.locator('#map-background-text')).toContainText('No se ha podido cargar parte del fondo cartográfico.');
      await expect(page.locator('#map-background-status .map-spinner')).toBeHidden();
    } else {
      await expect(page.locator('#map-background-status')).toBeHidden();
    }
  });
}

for (const failed of [false, true]) {
  test(`drops the CartoCiudad notice below its minimum zoom when tiles ${failed ? 'fail' : 'stall'}`, async ({ page }) => {
    let requests = 0;
    await page.route('**/wmts/ign-base?**', route => route.fulfill({ contentType: 'image/png', body: transparentTile }));
    await page.route('**/direcciones-ccpp?**', async route => {
      requests++;
      if (failed) await route.fulfill({ status: 503, body: '' });
    });
    await page.goto(`${mapPath}#prefix=08&lat=41.4&lng=2.1&zoom=11`);
    await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready', { timeout: 45000 });
    await expect(page.locator('#map-background-text')).toContainText('la capa CartoCiudad');
    await expect(page.locator('#map-background-status')).toHaveAttribute('data-state', failed ? 'error' : 'loading');
    const before = requests;
    await page.locator('.leaflet-control-zoom-out').click();
    await expect(page).toHaveURL(/zoom=10/);
    await expect(page.locator('#map-background-status')).toBeHidden();
    expect(requests).toBe(before);
    await page.locator('.leaflet-control-zoom-in').click();
    await expect(page.locator('#map-background-status')).toBeVisible();
  });
}

test('reserves the map area and shows preparation feedback before Leaflet arrives', async ({ page }) => {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/leaflet@1.9.4/dist/leaflet.js', async route => {
    await held;
    await route.continue();
  });
  await page.goto(mapPath, { waitUntil: 'commit' });
  await expect(page.locator('#map-loading-text')).toHaveText('Preparando mapa…');
  await expect(page.locator('#map-loading')).toBeVisible();
  await expect(page.locator('#postal-map')).toHaveCSS('position', 'absolute');
  // The theme's web fonts can swap in while Leaflet is held and move the toolbar by a pixel or two.
  // Measure after they settle, so only Leaflet's arrival is under test.
  await page.evaluate(() => document.fonts.ready);
  const initial = await page.locator('#postal-map').boundingBox();
  release();
  await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready', { timeout: 45000 });
  const ready = await page.locator('#postal-map').boundingBox();
  expect(Math.abs(ready.height - initial.height)).toBeLessThan(2);
  expect(Math.abs(ready.y - initial.y)).toBeLessThan(2);
});

test('replaces a stalled background spinner with a useful message and recovers after loading', async ({ page }) => {
  await page.clock.install();
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/direcciones-ccpp?**', route => route.fulfill({ contentType: 'image/png', body: transparentTile }));
  await page.route('**/wmts/ign-base?**', async route => {
    await held;
    await route.fulfill({ contentType: 'image/png', body: transparentTile });
  });
  await page.goto(mapPath, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready', { timeout: 45000 });
  await expect(page.locator('#map-background-status')).toHaveAttribute('data-state', 'loading');
  await page.clock.runFor(15001);
  await expect(page.locator('#map-background-text')).toContainText('El fondo cartográfico está tardando en responder.');
  await expect(page.locator('#map-background-status .map-spinner')).toBeHidden();
  release();
  await expect(page.locator('#map-background-status')).toBeHidden();
});

test('keeps postal areas clickable after geolocating and clears the location note', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 41.3874, longitude: 2.1686 });
  await page.route('**/reverseGeocode?*', route => route.fulfill({ json: { postalCode: '08002' } }));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(mapPath);
  await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready', { timeout: 45000 });
  await page.getByRole('button', { name: 'Localizarme', exact: true }).click();
  const note = page.locator('.postal-locate-status');
  await expect(note).toHaveText('Ubicación encontrada. Se muestran las áreas 08xxx.');
  const map = await page.locator('#postal-map').boundingBox();
  const point = { x: map.x + map.width / 2 + 60, y: map.y + map.height / 2 + 40 };
  // The user-location layer must not cover the postal areas.
  expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y).closest('.leaflet-user-location-pane') === null, point)).toBe(true);
  await page.mouse.click(point.x, point.y);
  await expect(page.locator('.leaflet-popup-content')).toContainText('Código postal');
  await expect(note).toBeEmpty();
  // Loading another prefix clears the previous location dot.
  const dot = page.locator('.leaflet-user-location-pane path');
  await expect(dot).toHaveCount(1);
  await page.locator('#postal-prefix').selectOption('28');
  await expect(page.locator('#map-status')).toHaveAttribute('data-state', 'ready', { timeout: 45000 });
  await expect(dot).toHaveCount(0);
});

test('keeps focus inside layer labels and the search bar in landscape', async ({ page }) => {
  await page.setViewportSize({ width: 667, height: 320 });
  await page.goto(mapPath);
  await page.locator('.leaflet-control-layers-toggle').press('Space');
  await expect(page.locator('.layers-close')).toBeFocused();
  await page.keyboard.press('Tab');
  const label = page.locator('.leaflet-control-layers label').first();
  await expect(label.locator('input')).toBeFocused();
  await expect(label).toHaveCSS('outline-offset', '-3px');
  await expect(label).toHaveCSS('outline-style', 'solid');
  await expect(label.locator('input')).toHaveCSS('outline-style', 'none');
  await page.keyboard.press('Escape');
  await page.emulateMedia({ forcedColors: 'active' });
  await page.locator('#address-open').click();
  await expect(page.locator('#address-query')).toBeFocused();
  await expect(page.locator('.address-field')).toHaveCSS('outline-style', 'solid');
  await expect(page.locator('.address-field')).toHaveCSS('outline-offset', '-2px');
});
