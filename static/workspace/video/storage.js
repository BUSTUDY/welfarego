/**
 * 웰페어고 영상 편집기 — IndexedDB 자동 저장 및 프로젝트/미디어 복구
 * (새로고침해도 편집 중인 타임라인과 업로드한 영상·사진·음악 파일을 그대로 복구)
 */

const DB_NAME = "welfarego_video_studio_v2";
const DB_VERSION = 1;
const STORE_STATE = "workspace";
const STORE_BLOBS = "media_blobs";

function openDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB 미지원"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_STATE)) db.createObjectStore(STORE_STATE);
      if (!db.objectStoreNames.contains(STORE_BLOBS)) db.createObjectStore(STORE_BLOBS);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveMediaBlobDB(mediaId, meta, blob) {
  try {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_BLOBS, "readwrite");
      tx.objectStore(STORE_BLOBS).put({ meta, blob }, mediaId);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Quota or private-browsing fallback: silently ignore
  }
}

export async function saveProjectStateDB(projectClean, mediaIds) {
  try {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_STATE, "readwrite");
      tx.objectStore(STORE_STATE).put(
        { project: projectClean, mediaIds, savedAt: Date.now() },
        "current"
      );
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch {
    return false;
  }
}

export async function loadWorkspaceDB() {
  try {
    const db = await openDB();
    const saved = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_STATE, "readonly");
      const req = tx.objectStore(STORE_STATE).get("current");
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    if (!saved || !saved.project) {
      db.close();
      return null;
    }
    const mediaEntries = [];
    for (const id of saved.mediaIds || []) {
      const rec = await new Promise((resolve) => {
        const tx = db.transaction(STORE_BLOBS, "readonly");
        const req = tx.objectStore(STORE_BLOBS).get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
      if (rec) mediaEntries.push({ id, ...rec });
    }
    db.close();
    return { project: saved.project, savedAt: saved.savedAt, mediaEntries };
  } catch {
    return null;
  }
}

export async function clearWorkspaceDB() {
  try {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_STATE, STORE_BLOBS], "readwrite");
      tx.objectStore(STORE_STATE).clear();
      tx.objectStore(STORE_BLOBS).clear();
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}
