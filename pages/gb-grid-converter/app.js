const get = id => document.getElementById(id);

if ("serviceWorker" in navigator && ["https:", "http:"].includes(location.protocol)) {
  navigator.serviceWorker.register("./sw.js").catch(error => {
    console.warn("Offline setup failed.", error);
  });
}
const form = get("converter");
const height = get("height");
const heightField = get("height-field");
const epoch = get("epoch");
const dateMode = get("survey-date-mode");
const earlierDateField = get("earlier-date-field");
const status = get("status");
const output = get("output");
const result = get("result");
const fullOutput = get("full-output");
const gridResult = get("grid-result");
const geographicResult = get("geographic-result");
const preferences = get("preferences");
const preferredEtrs = get("prefer-etrs");
const gridFormat = get("grid-format");
const geographicFormat = get("geographic-format");
const preferenceKey = "gb-grid-converter-preferences";
let latestPoints;
let inputPoint;
const mapLinks = get("map-links");
const gridFile = get("grid-file");
const gridStatus = get("grid-status");
const removeGrid = get("remove-grid");
const conversionFields = get("conversion-fields");
const deviceLocation = get("device-location");
const locationStatus = get("location-status");
const coordinatePaste = get("coordinate-paste");
const pasteStatus = get("paste-status");
const gridSetup = get("grid-setup");
const names = {
  grid: "OSGB36 British National Grid",
  etrs: "ETRS89 (OS Net v2009)",
  wgs: "WGS 84 (G2296)",
};

function localDate(daysAgo = 0) {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function updateDateControls() {
  epoch.max = localDate(1);
  const earlier = dateMode.value === "earlier";
  earlierDateField.hidden = epoch.disabled = !earlier;
  epoch.required = earlier;
}

function preferredDate() {
  return dateMode.value === "earlier" && epoch.value && epoch.validity.valid ? epoch.value : localDate();
}

try {
  const stored = JSON.parse(localStorage.getItem(preferenceKey));
  if (stored) {
    if (stored.input === "etrs") preferredEtrs.checked = true;
    if (/^\d{4}-\d{2}-\d{2}$/.test(stored.surveyDate) && stored.surveyDate <= localDate(1)) {
      epoch.value = stored.surveyDate;
      dateMode.value = "earlier";
    }
    const previousFormat = preferredEtrs.checked ? stored.etrsFormat : stored.wgsFormat;
    for (const [field, value] of [[gridFormat, stored.gridFormat], [geographicFormat, stored.geographicFormat ?? previousFormat]]) {
      if ([...field.options].some(option => option.value === value)) {
        field.value = value;
      }
    }
  }
} catch {
  // Preferences still work for this session when browser storage is unavailable.
}
updateDateControls();
const geographicPreference = () => preferredEtrs.checked ? "etrs" : "wgs";
let lastGeographicPreference = geographicPreference();

get("open-preferences").addEventListener("click", () => {
  updateDateControls();
  preferences.showModal();
});
preferences.addEventListener("change", event => {
  updateDateControls();
  const geographicSystem = geographicPreference();
  try {
    localStorage.setItem(preferenceKey, JSON.stringify({
      input: geographicSystem,
      surveyDate: dateMode.value === "earlier" && epoch.validity.valid ? epoch.value : null,
      gridFormat: gridFormat.value, geographicFormat: geographicFormat.value,
    }));
  } catch {
    // Leave the selected controls usable for the current session.
  }
  const changedSystem = lastGeographicPreference !== geographicSystem;
  lastGeographicPreference = geographicSystem;
  if (changedSystem && !inputPoint?.device && coordinatePaste.value.trim()) readPaste(false);
  else if (inputPoint && !inputPoint.date && (event.target === dateMode || event.target === epoch)) {
    form.requestSubmit();
  } else if (latestPoints) renderSummary();
});

function renderSummary() {
  get("geographic-result-label").textContent = names[geographicPreference()];
  for (const key of ["grid", geographicPreference()]) {
    const field = key === "grid" ? gridResult : geographicResult;
    const point = latestPoints[key];
    const format = Number((key === "grid" ? gridFormat : geographicFormat).value);
    if (point && key === "grid" && (format === 5 || format === 6)) {
      field.value = formatCompactGrid(point, format === 6);
    } else if (point) {
      const lines = formatCoordinateResult(key, point);
      const positions = key === "grid" ? lines.filter((line, index) => !index || line.endsWith("grid square)")) : lines.slice(0, 4);
      field.value = positions[format] ?? positions[0];
      if (point[2] !== null) field.value += "\n" + lines.at(-1);
    } else {
      field.value = "";
    }
    field.placeholder = point ? "" : "Unavailable";
    get(key === "grid" ? "copy-grid-result" : "copy-geographic-result").disabled = !point;
  }
}

function clearResult() {
  output.hidden = fullOutput.hidden = true;
  latestPoints = undefined;
  status.textContent = "";
}

function updateLabels() {
  const source = inputPoint?.system;
  const showManualHeight = !!inputPoint && inputPoint.height === undefined;
  heightField.hidden = height.disabled = !showManualHeight;
  if (!showManualHeight) height.value = "";
  get("height-label").textContent = source === "grid" ? "Height (m above Ordnance Datum) · optional"
    : source === "etrs" ? "ETRS89 ellipsoidal height (m) · optional"
    : "WGS 84 ellipsoidal height (m) · optional";
}

function readPaste(clearHeight = true) {
  clearResult();
  inputPoint = undefined;
  locationStatus.textContent = "";
  pasteStatus.textContent = "";
  if (clearHeight) height.value = "";
  if (!coordinatePaste.value.trim()) {
    updateLabels();
    return;
  }
  try {
    const point = parseCoordinateText(coordinatePaste.value, geographicPreference());
    if (point.system !== "grid") {
      const inRegion = (lat, lon) => lat >= 48 && lat <= 62 && lon >= -11 && lon <= 6;
      if (point.swappable && inRegion(point.second, point.first)) {
        [point.first, point.second] = [point.second, point.first];
      }
      if (!inRegion(point.first, point.second)) throw new Error("This position is outside the British National Grid area.");
    }
    inputPoint = point;
    updateLabels();
    form.requestSubmit();
  } catch (error) {
    updateLabels();
    pasteStatus.textContent = error.message;
  }
}
coordinatePaste.addEventListener("input", () => {
  coordinatePaste.rows = 2;
  readPaste();
});
height.addEventListener("change", () => { if (inputPoint) form.requestSubmit(); });

deviceLocation.addEventListener("click", () => {
  if (!navigator.geolocation) {
    locationStatus.textContent = "Device location is unavailable. Open the HTTPS site or enter coordinates manually.";
    return;
  }
  locationStatus.textContent = "Finding device location…";
  conversionFields.disabled = gridFile.disabled = removeGrid.disabled = true;
  function unlock() {
    conversionFields.disabled = gridFile.disabled = removeGrid.disabled = false;
  }
  navigator.geolocation.getCurrentPosition(position => {
    const { latitude, longitude, accuracy, altitude, altitudeAccuracy } = position.coords;
    const hasHeight = Number.isFinite(altitude);
    clearResult();
    pasteStatus.textContent = "";
    const date = new Date(position.timestamp).toISOString().slice(0, 10);
    coordinatePaste.value = [
      "Direct device reading",
      `WGS 84 (GPS) · ${date} · input`,
      `${latitude.toFixed(9)}, ${longitude.toFixed(9)}`,
      ...(hasHeight ? [`Ellipsoidal height ${altitude.toFixed(3)} m`] : []),
    ].join("\n");
    coordinatePaste.rows = hasHeight ? 4 : 3;
    height.value = "";
    inputPoint = { system: "wgs", first: latitude, second: longitude,
      height: hasHeight ? altitude : undefined, date, device: true };
    updateLabels();
    const heightStatus = !hasHeight ? "The device supplied no height."
      : Number.isFinite(altitudeAccuracy) ? `Reported height accuracy ${Math.ceil(altitudeAccuracy)} m.`
      : "The device supplied a height without an accuracy estimate.";
    locationStatus.textContent = `Device location, reported horizontal accuracy ${Math.ceil(accuracy)} m. ${heightStatus} G2296 is assumed for this approximate conversion.`;
    unlock();
    form.requestSubmit();
  }, error => {
    locationStatus.textContent = error.code === 1
      ? "Location permission was denied. You can enter coordinates manually."
      : "Could not get device location. Try again or enter coordinates manually.";
    unlock();
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
});

let convert;
let saved = false;

async function persistenceStatus(request = false) {
  try {
    return request ? await navigator.storage.persist() : await navigator.storage.persisted();
  } catch {
    return false;
  }
}

function showSavedGrid(persistent) {
  gridStatus.textContent = persistent
    ? "OSTN15/OSGM15 saved on this device. Persistent storage granted."
    : "OSTN15/OSGM15 saved on this device. The browser may remove the saved copy.";
}

function placeGridSetup() {
  if (saved) {
    get("transformation-details").before(gridSetup);
    gridSetup.open = false;
  } else {
    form.before(gridSetup);
    gridSetup.open = true;
  }
}

async function restoreGrid() {
  gridFile.disabled = true;
  try {
    const data = await loadSavedGrid();
    convert = makeConverter(data);
    saved = true;
    showSavedGrid(await persistenceStatus());
    placeGridSetup();
  } catch (error) {
    gridStatus.textContent = error.name === "NotFoundError"
      ? "Select the ZIP to install the grid."
      : "No saved grid could be loaded. Select the ZIP to use it in this browser.";
  } finally {
    gridFile.disabled = false;
    conversionFields.disabled = false;
    removeGrid.hidden = !saved;
  }
}

gridFile.addEventListener("change", async () => {
  const file = gridFile.files[0];
  if (!file) return;
  const previousStatus = gridStatus.textContent;
  const persistence = persistenceStatus(true);
  gridFile.disabled = removeGrid.disabled = conversionFields.disabled = true;
  gridStatus.textContent = "Reading the Ordnance Survey grid…";
  try {
    const data = await importGrid(file);
    convert = makeConverter(data);
    clearResult();
    try {
      await saveGrid(data);
      saved = true;
      showSavedGrid(await persistence);
      placeGridSetup();
    } catch {
      gridStatus.textContent = "Grid ready for this session. The browser could not save this copy.";
    }
  } catch (error) {
    gridStatus.textContent = error.message + (convert ? " " + previousStatus : "");
  } finally {
    gridFile.value = "";
    gridFile.disabled = removeGrid.disabled = false;
    conversionFields.disabled = false;
    removeGrid.hidden = !saved;
  }
});

removeGrid.addEventListener("click", async () => {
  gridFile.disabled = removeGrid.disabled = conversionFields.disabled = true;
  try {
    await deleteSavedGrid();
    saved = false;
    convert = undefined;
    clearResult();
    gridStatus.textContent = "Saved grid removed. You can import the original ZIP again.";
    placeGridSetup();
  } catch {
    gridStatus.textContent = "The browser could not remove the saved grid.";
  } finally {
    gridFile.disabled = removeGrid.disabled = false;
    conversionFields.disabled = false;
    removeGrid.hidden = !saved;
  }
});

restoreGrid();
form.addEventListener("submit", async event => {
  event.preventDefault();
  if (!inputPoint) return;
  clearResult();
  status.textContent = "Converting…";
  conversionFields.disabled = gridFile.disabled = removeGrid.disabled = true;
  try {
    const { system: source, first, second, note: inputNote } = inputPoint;
    const date = inputPoint.date ?? preferredDate();
    const input = [first, second, inputPoint.height ?? (height.value ? height.valueAsNumber : null)];
    if (!input.every(value => value === null || Number.isFinite(value))) {
      throw new Error("Enter valid coordinates and height.");
    }
    if (source !== "grid" && (Math.abs(input[0]) > 90 || Math.abs(input[1]) > 180)) {
      throw new Error("Latitude must be within ±90° and longitude within ±180°.");
    }
    let points = {};
    let note = "Import the Ordnance Survey grid to convert between coordinate systems.";
    if (convert) {
      try {
        ({ points, note } = await convert(source, ...input, date));
      } catch (error) {
        if (/outside the OSTN15/i.test(error.message)) throw error;
        note = error.message;
      }
    }
    points[source] = input;
    latestPoints = points;
    renderSummary();
    result.replaceChildren();
    for (const key of ["grid", "wgs", "etrs"].filter(key => points[key])) {
      if (result.hasChildNodes()) result.append("\n\n");
      const title = document.createElement("strong");
      const heading = { grid: names.grid, wgs: "WGS 84 (GPS)", etrs: "ETRS89 (European plate)" }[key];
      title.textContent = heading + (key === source ? " · input" : "");
      const lines = formatCoordinateResult(key, points[key])
        .map(line => line.replace(/ \(\d+ m grid square\)$/, ""));
      result.append(title, "\n" + lines.join("\n"));
    }
    if (inputNote) result.append("\n\n" + inputNote);
    if (locationStatus.textContent.startsWith("Device location,")) {
      result.append("\n\n" + locationStatus.textContent);
    }
    mapLinks.hidden = !points.wgs;
    if (points.wgs) {
      const [lat, lon] = points.wgs.slice(0, 2).map(value => value.toFixed(8));
      const position = encodeURIComponent(`${lat},${lon}`);
      get("google-map").href = `https://www.google.com/maps/search/?api=1&query=${position}`;
      get("apple-map").href = `https://maps.apple.com/?ll=${position}&q=${position}`;
      get("osm-map").href = `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=18/${lat}/${lon}`;
    }
    output.hidden = fullOutput.hidden = false;
    status.textContent = note || "Conversion complete.";
  } catch (error) {
    status.textContent = error.message;
  } finally {
    conversionFields.disabled = gridFile.disabled = removeGrid.disabled = false;
  }
});

async function copyText(text, label, select) {
  try {
    await navigator.clipboard.writeText(text);
    status.textContent = label + " copied.";
  } catch {
    select();
    status.textContent = label + " selected. Use your device’s copy command.";
  }
}

get("copy").addEventListener("click", () => {
  copyText(result.textContent, "All results", () => {
    const range = document.createRange();
    range.selectNodeContents(result);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  });
});

for (const [id, field, label] of [
  ["copy-grid-result", gridResult, "OSGB36 result"],
  ["copy-geographic-result", geographicResult, "Geographic result"],
]) {
  get(id).addEventListener("click", () => {
    if (!field.value) return;
    copyText(field.value, label, () => {
      field.focus();
      field.select();
    });
  });
}
