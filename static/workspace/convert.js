const mode = document.querySelector("#mode");
const picker = document.querySelector("#files");
const status = document.querySelector("#status");
const results = document.querySelector("#results");
const form = document.querySelector("#converter");
const queue = document.querySelector("#queue");
const vendor = "/static/workspace-vendor/";
const maxPixels = 16_000_000;
const maxOutput = 160 * 1024 ** 2;
let inputs = [];
let downloads = [];

function clearResults() {
  downloads.forEach((url) => URL.revokeObjectURL(url));
  downloads = [];
  results.replaceChildren();
  status.textContent = "";
  status.classList.remove("error");
}

function showQueue() {
  queue.replaceChildren();
  queue.hidden = inputs.length < 2;
  inputs.forEach((file, index) => {
    const item = document.createElement("li");
    item.textContent = file.name;
    if (mode.value === "images-pdf") {
      for (const [caption, delta] of [
        ["위로", -1],
        ["아래로", 1],
      ]) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = caption;
        button.ariaLabel = file.name + " " + caption;
        const target = index + delta;
        button.disabled = target < 0 || target >= inputs.length;
        button.onclick = () => {
          [inputs[target], inputs[index]] = [inputs[index], inputs[target]];
          clearResults();
          showQueue();
          queue.children[target]
            ?.querySelector("button:not(:disabled)")
            ?.focus();
        };
        item.append(button);
      }
    }
    queue.append(item);
  });
}

function configure() {
  const pdf = mode.value.startsWith("pdf-");
  picker.multiple = !pdf;
  const accepts = {
    "images-pdf": "image/jpeg,image/png,.jpg,.jpeg,.png",
    "png-jpeg": "image/png,.png",
    "jpeg-png": "image/jpeg,.jpg,.jpeg",
  };
  picker.accept = pdf ? "application/pdf,.pdf" : accepts[mode.value];
  document.querySelector("#hint").textContent = pdf
    ? "PDF 한 개를 선택하세요. 모든 페이지를 차례대로 변환합니다."
    : mode.value === "images-pdf"
      ? "여러 장을 선택하고 페이지 순서를 조정할 수 있습니다."
      : "같은 형식의 이미지 여러 장을 함께 변환할 수 있습니다.";
  picker.value = "";
  inputs = [];
  showQueue();
  clearResults();
}
mode.addEventListener("change", configure);
picker.addEventListener("change", () => {
  inputs = Array.from(picker.files);
  clearResults();
  showQueue();
});

function canvasBlob(canvas, format) {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(blob)
          : reject(new Error("이미지를 저장할 수 없습니다.")),
      "image/" + format,
      0.94,
    ),
  );
}

function basename(file) {
  return (
    file.name
      .replace(/\.[^.]*$/, "")
      .replace(/[\\/:*?"<>|\x00-\x1f]/g, "_")
      .slice(0, 100) || "파일"
  );
}

async function imageFile(file, format) {
  const url = URL.createObjectURL(file);
  const image = new Image();
  const canvas = document.createElement("canvas");
  try {
    image.src = url;
    await image.decode();
    const { naturalWidth: width, naturalHeight: height } = image;
    if (
      !width ||
      !height ||
      width * height > maxPixels ||
      Math.max(width, height) > 16384
    ) {
      throw new Error(
        "이미지 한 장은 1,600만 화소, 한 변은 16,384픽셀 이하여야 합니다.",
      );
    }
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (format === "jpeg") {
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(image, 0, 0);
    return await canvasBlob(canvas, format);
  } finally {
    URL.revokeObjectURL(url);
    canvas.width = canvas.height = 0;
  }
}

async function renderPdf(file, format, append) {
  const root = new URL(vendor + "pdfjs-dist/", location.href).href;
  const pdfjs = await import(root + "legacy/build/pdf.min.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc =
    root + "legacy/build/pdf.worker.min.mjs";
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    isEvalSupported: false,
    enableXfa: true,
    cMapUrl: root + "cmaps/",
    cMapPacked: true,
    standardFontDataUrl: root + "standard_fonts/",
    wasmUrl: root + "wasm/",
    iccUrl: root + "iccs/",
  });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > 150)
      throw new Error("한 번에 변환할 수 있는 PDF는 150쪽까지입니다.");
    for (let i = 1; i <= pdf.numPages; i++) {
      status.textContent =
        "PDF " + pdf.numPages + "쪽 중 " + i + "쪽을 변환하고 있습니다.";
      const page = await pdf.getPage(i);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(
        2,
        Math.sqrt(maxPixels / (base.width * base.height)),
        8192 / Math.max(base.width, base.height),
      );
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      try {
        await page.render({ canvas, viewport, background: "#fff" }).promise;
        append(
          basename(file) +
            "-" +
            String(i).padStart(3, "0") +
            "." +
            (format === "jpeg" ? "jpg" : "png"),
          await canvasBlob(canvas, format),
        );
      } finally {
        page.cleanup();
        canvas.width = canvas.height = 0;
      }
    }
  } finally {
    await task.destroy();
  }
}

async function createPdf(files) {
  if (!window.PDFLib)
    await new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = vendor + "pdf-lib/dist/pdf-lib.min.js";
      script.onload = resolve;
      script.onerror = () =>
        reject(new Error("PDF 작성 도구를 불러올 수 없습니다."));
      document.head.append(script);
    });
  const pdf = await window.PDFLib.PDFDocument.create();
  for (const [i, file] of files.entries()) {
    status.textContent =
      i + 1 + " / " + files.length + " 이미지를 PDF에 넣고 있습니다.";
    const jpeg = /\.jpe?g$/i.test(file.name) || file.type === "image/jpeg";
    const img = await imageFile(file, jpeg ? "jpeg" : "png");
    const data = await img.arrayBuffer();
    const image = jpeg ? await pdf.embedJpg(data) : await pdf.embedPng(data);
    const scale = Math.min(0.75, 14400 / Math.max(image.width, image.height));
    const width = image.width * scale,
      height = image.height * scale;
    pdf
      .addPage([width, height])
      .drawImage(image, { x: 0, y: 0, width, height });
  }
  return new Blob([await pdf.save()], { type: "application/pdf" });
}

function offer(name, blob) {
  const url = URL.createObjectURL(blob);
  downloads.push(url);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.textContent = name + " 다운로드";
  const row = document.createElement("div");
  row.append(link);
  results.append(row);
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!inputs.length) return;
  clearResults();
  const controls = [...form.querySelectorAll("button,input,select")];
  const original = controls.map((control) => control.disabled);
  controls.forEach((control) => {
    control.disabled = true;
  });
  form.setAttribute("aria-busy", "true");
  status.textContent = "변환을 시작합니다.";
  const files = [];
  let size = 0;
  function append(name, blob) {
    size += blob.size;
    if (size > maxOutput)
      throw new Error("결과가 160MB를 초과합니다. 원본을 나누어 변환하세요.");
    files.push({ name, blob });
  }
  try {
    if (
      inputs.length > 100 ||
      inputs.reduce((sum, file) => sum + file.size, 0) > 80 * 1024 ** 2
    )
      throw new Error(
        "한 번에 최대 100개, 원본 합계 80MB까지 선택할 수 있습니다.",
      );
    if (mode.value.startsWith("pdf-")) {
      await renderPdf(inputs[0], mode.value.split("-")[1], append);
    } else if (mode.value === "images-pdf") {
      append(
        basename(inputs[0]) + (inputs.length > 1 ? "-모음" : "") + ".pdf",
        await createPdf(inputs),
      );
    } else {
      const format = mode.value.split("-")[1];
      for (const [index, file] of inputs.entries()) {
        status.textContent =
          index + 1 + " / " + inputs.length + " 이미지를 변환하고 있습니다.";
        const prefix =
          inputs.length > 1 ? String(index + 1).padStart(3, "0") + "-" : "";
        append(
          prefix + basename(file) + (format === "jpeg" ? ".jpg" : ".png"),
          await imageFile(file, format),
        );
      }
    }
    let zip;
    if (files.length > 1) {
      const { zipSync } = await import(vendor + "fflate/esm/browser.js");
      const entries = Object.create(null);
      for (const { name, blob } of files)
        entries[name] = new Uint8Array(await blob.arrayBuffer());
      zip = new Blob([zipSync(entries, { level: 0 })], {
        type: "application/zip",
      });
    }
    if (zip) offer("변환결과.zip", zip);
    files.forEach(({ name, blob }) => offer(name, blob));
    status.textContent = "변환 완료 · 결과 파일 " + files.length + "개";
  } catch (error) {
    console.warn("File conversion:", error.name, error.message);
    clearResults();
    status.classList.add("error");
    status.textContent =
      error.name === "PasswordException"
        ? "암호로 보호된 PDF입니다. 암호를 해제한 사본을 선택하세요."
        : /[가-힣]/.test(error.message)
          ? error.message
          : "변환할 수 없습니다. 선택한 형식과 파일 상태를 확인하세요.";
  } finally {
    form.removeAttribute("aria-busy");
    controls.forEach((control, i) => {
      control.disabled = original[i];
    });
  }
});
configure();
