const get = id => document.getElementById(id);

if ("serviceWorker" in navigator && ["https:", "http:"].includes(location.protocol)) {
  navigator.serviceWorker.register("./sw.js").catch(error => {
    console.warn("Offline setup failed.", error);
  });
}
const form = get("converter");
const system = get("system");
const first = get("first");
const second = get("second");
const height = get("height");
const epoch = get("epoch");
const status = get("status");
const output = get("output");
const result = get("result");
const fullOutput = get("full-output");
const summaryResults = get("summary-results");
const preferences = get("preferences");
const defaultInput = get("default-input");
const showEtrs = get("show-etrs");
const formats = { grid: get("grid-format"), wgs: get("wgs-format"), etrs: get("etrs-format") };
const preferenceKey = "gb-grid-converter-preferences";
let latestPoints;
const mapLinks = get("map-links");
const gridFile = get("grid-file");
const gridStatus = get("grid-status");
const removeGrid = get("remove-grid");
const conversionFields = get("conversion-fields");
const deviceLocation = get("device-location");
const locationStatus = get("location-status");
const coordinatePaste = get("coordinate-paste");
const pasteStatus = get("paste-status");
const swapCoordinates = get("swap-coordinates");
const gridSetup = get("grid-setup");
const names = {
  grid: "OSGB36 British National Grid",
  etrs: "ETRS89 (OS Net v2009)",
  wgs: "WGS 84 (G2296)",
};

try {
  const stored = JSON.parse(localStorage.getItem(preferenceKey));
  if (stored) {
    if (["wgs", "etrs"].includes(stored.input)) defaultInput.value = stored.input;
    showEtrs.checked = stored.etrs !== false;
    for (const [key, field] of Object.entries(formats)) {
      if ([...field.options].some(option => option.value === stored[key + "Format"])) {
        field.value = stored[key + "Format"];
      }
    }
  }
} catch {
  // Preferences still work for this session when browser storage is unavailable.
}
system.value = defaultInput.value;
updateLabels();

get("open-preferences").addEventListener("click", () => preferences.showModal());
preferences.addEventListener("change", () => {
  try {
    localStorage.setItem(preferenceKey, JSON.stringify({
      input: defaultInput.value, etrs: showEtrs.checked,
      gridFormat: formats.grid.value, wgsFormat: formats.wgs.value, etrsFormat: formats.etrs.value,
    }));
  } catch {
    // Leave the selected controls usable for the current session.
  }
  if (!first.value && !second.value) {
    system.value = defaultInput.value;
    updateLabels();
  }
  if (latestPoints) renderSummary();
});

function renderSummary() {
  summaryResults.replaceChildren();
  for (const key of ["grid", "wgs", "etrs"]) {
    if (key === "etrs" && !showEtrs.checked) continue;
    const title = document.createElement("dt");
    const value = document.createElement("dd");
    title.textContent = names[key];
    const point = latestPoints[key];
    if (point) {
      const lines = formatCoordinateResult(key, point);
      const positions = key === "grid" ? lines.filter((line, index) => !index || line.endsWith("grid square)")) : lines.slice(0, 4);
      value.textContent = (positions[Number(formats[key].value)] ?? positions[0]).replace(/^[^:]+: /, "");
      if (point[2] !== null) value.textContent += "\n" + lines.at(-1);
    } else {
      value.textContent = "Unavailable";
    }
    summaryResults.append(title, value);
  }
}

const today = new Date();
epoch.value = new Date(today.getTime() - today.getTimezoneOffset() * 60_000)
  .toISOString().slice(0, 10);

function clearResult() {
  output.hidden = fullOutput.hidden = true;
  latestPoints = undefined;
  status.textContent = "";
}

function updateLabels() {
  const isGrid = system.value === "grid";
  get("first-label").textContent = isGrid ? "Easting (m)" : "Latitude (°)";
  get("second-label").textContent = isGrid ? "Northing (m)" : "Longitude (°)";
  get("height-label").textContent = isGrid ? "Height (m AOD) · optional" : "Ellipsoidal height (m) · optional";
}

system.addEventListener("change", () => {
  first.value = second.value = height.value = "";
  updateLabels();
});
form.addEventListener("input", () => {
  locationStatus.textContent = "";
  pasteStatus.textContent = "";
  swapCoordinates.hidden = true;
  clearResult();
});

let pasteNote = "";
function showPastedCoordinates() {
  const grid = system.value === "grid";
  pasteStatus.textContent = `Read as ${names[system.value]} · ${grid ? "E" : "Lat"} ${first.value}, ${grid ? "N" : "Lon"} ${second.value}.`
    + (pasteNote ? " " + pasteNote : "");
}

coordinatePaste.addEventListener("input", event => {
  event.stopPropagation();
  clearResult();
  pasteStatus.textContent = "";
  swapCoordinates.hidden = true;
  first.value = second.value = height.value = "";
  if (!coordinatePaste.value.trim()) return;
  try {
    const point = parseCoordinateText(coordinatePaste.value, defaultInput.value);
    if (point.system !== "grid") {
      const inRegion = (lat, lon) => lat >= 48 && lat <= 62 && lon >= -11 && lon <= 6;
      if (point.swappable && inRegion(point.second, point.first)) {
        [point.first, point.second] = [point.second, point.first];
      }
      if (!inRegion(point.first, point.second)) throw new Error("This position is outside the British National Grid area.");
    }
    system.value = point.system;
    first.value = String(point.first);
    second.value = String(point.second);
    height.value = "";
    locationStatus.textContent = "";
    pasteNote = point.note || "";
    swapCoordinates.hidden = !(point.system === "grid" && point.swappable);
    clearResult();
    updateLabels();
    showPastedCoordinates();
    form.requestSubmit();
  } catch (error) {
    pasteStatus.textContent = error.message;
  }
});

swapCoordinates.addEventListener("click", () => {
  [first.value, second.value] = [second.value, first.value];
  clearResult();
  showPastedCoordinates();
  form.requestSubmit();
});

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
    swapCoordinates.hidden = true;
    system.value = "wgs";
    first.value = String(latitude);
    second.value = String(longitude);
    height.value = hasHeight ? String(altitude) : "";
    epoch.value = new Date(position.timestamp).toISOString().slice(0, 10);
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
    gridSetup.parentElement.append(gridSetup);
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
  clearResult();
  status.textContent = "Converting…";
  conversionFields.disabled = gridFile.disabled = removeGrid.disabled = true;
  try {
    const source = system.value;
    const date = epoch.value;
    const input = [first.valueAsNumber, second.valueAsNumber, height.value ? height.valueAsNumber : null];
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
    result.textContent = ["grid", "wgs", "etrs"].filter(key => points[key])
      .map(key => {
        const title = names[key] + (key === "wgs" ? " · " + date : "") + (key === source ? " · input" : "");
        return [title, ...formatCoordinateResult(key, points[key])].join("\n");
      }).join("\n\n");
    if (locationStatus.textContent.startsWith("Device location,")) {
      result.textContent += "\n\n" + locationStatus.textContent;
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

get("copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(result.textContent);
    status.textContent = "Results copied.";
  } catch {
    const range = document.createRange();
    range.selectNodeContents(result);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    status.textContent = "Results selected. Use your device’s copy command.";
  }
});
