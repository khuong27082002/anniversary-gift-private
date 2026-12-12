(function () {
  const byId = (id) => document.getElementById(id);
  let pendingAudio = null;
  let removeSavedAudio = false;
  let toastTimer;

  function toast(message) {
    const element = byId("admin-toast");
    element.textContent = message;
    element.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => element.classList.remove("is-visible"), 2800);
  }

  async function api(url, options = {}) {
    const response = await fetch(url, { credentials: "same-origin", ...options });
    const data = response.status === 204 ? {} : await response.json().catch(() => ({}));
    if (response.status === 401) {
      window.location.replace("/login");
      throw new Error("Phiên đăng nhập đã hết hạn.");
    }
    if (!response.ok) throw new Error(data.error || "Không thể hoàn tất thao tác.");
    return data;
  }

  async function loadSettings() {
    let settings;
    try {
      settings = await api("/api/admin/settings");
    } catch (error) {
      if (window.MemoryStore) settings = await window.MemoryStore.getSettings();
      else throw error;
    }
    byId("start-date").value = settings.startDate || "";
    byId("letter").value = settings.letter || "";
    byId("signature").value = settings.signature || "";
    byId("song-name").value = settings.songName || "";
    byId("cover-url").value = settings.coverUrl || "";
    updateCoverPreview(settings.coverUrl || "");
    byId("audio-status").textContent = settings.audioUrl ? `Đang có tệp nhạc: ${settings.audioName || "đã lưu"}.` : "Chưa có bài hát được lưu.";
  }

  function updateCoverPreview(url) {
    const preview = byId("cover-preview");
    const status = byId("cover-status");
    preview.classList.add("d-none");
    preview.onload = () => {
      preview.classList.remove("d-none");
      status.textContent = "Ảnh bìa đã tải.";
    };
    preview.onerror = () => {
      preview.classList.add("d-none");
      status.textContent = url ? "Không tải được ảnh. Hãy kiểm tra URL ảnh trực tiếp." : "";
    };
    preview.removeAttribute("src");
    if (url) preview.src = url;
  }

  async function renderPhotos() {
    let photos;
    try {
      photos = await api("/api/photos");
    } catch (error) {
      if (window.MemoryStore) photos = await window.MemoryStore.getPhotos();
      else throw error;
    }
    const list = byId("photo-list");
    list.replaceChildren();
    if (!photos.length) {
      const empty = document.createElement("p");
      empty.className = "empty-photos";
      empty.textContent = "Chưa có ảnh do bạn tải lên.";
      list.append(empty);
      return;
    }
    photos.forEach((photo) => {
      const row = document.createElement("div");
      row.className = "admin-photo-row";
      const image = document.createElement("img");
      image.src = photo.url;
      image.alt = photo.caption || "Ảnh kỉ niệm";
      const caption = document.createElement("span");
      caption.className = "admin-photo-caption";
      caption.textContent = photo.caption || photo.name || "Ảnh kỉ niệm";
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "remove-photo";
      remove.setAttribute("aria-label", "Xóa ảnh");
      remove.title = "Xóa ảnh";
      remove.innerHTML = '<i class="bi bi-trash3"></i>';
      remove.addEventListener("click", async () => {
        try {
          if (photo.id && photo.url) await api(`/api/admin/photos/${encodeURIComponent(photo.id)}`, { method: "DELETE" });
          else if (window.MemoryStore) await window.MemoryStore.deletePhoto(photo.id);
          await renderPhotos();
        } catch (error) { toast(error.message); }
      });
      if (photo.image && !photo.url) image.src = URL.createObjectURL(photo.image);
      row.append(image, caption, remove);
      list.append(row);
    });
  }

  byId("audio-file").addEventListener("change", (event) => {
    pendingAudio = event.target.files[0] || null;
    removeSavedAudio = false;
    byId("audio-status").textContent = pendingAudio ? `Sẽ lưu: ${pendingAudio.name}` : "Chưa chọn tệp mới.";
  });

  byId("cover-url").addEventListener("input", (event) => updateCoverPreview(event.target.value.trim()));

  byId("remove-audio").addEventListener("click", () => {
    pendingAudio = null;
    removeSavedAudio = true;
    byId("audio-file").value = "";
    byId("audio-status").textContent = "Bài hát sẽ được xóa khi bạn lưu thay đổi.";
  });

  byId("photo-files").addEventListener("change", async (event) => {
    const files = [...event.target.files];
    if (!files.length) return;
    try {
      for (const file of files) {
        try {
          await api("/api/admin/photos", {
            method: "POST",
            headers: { "Content-Type": file.type, "X-File-Name": encodeURIComponent(file.name) },
            body: file
          });
        } catch (error) {
          if (!window.MemoryStore) throw error;
          await window.MemoryStore.addPhoto({ image: file, name: file.name, caption: file.name.replace(/\.[^.]+$/, "") });
        }
      }
      await renderPhotos();
      toast(`Đã thêm ${files.length} ảnh vào album.`);
    } catch (error) {
      toast(error.message);
    } finally {
      event.target.value = "";
    }
  });

  byId("settings-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const settings = {
      startDate: byId("start-date").value,
      letter: byId("letter").value.trim(),
      signature: byId("signature").value.trim(),
      songName: byId("song-name").value.trim(),
      coverUrl: byId("cover-url").value.trim()
    };
    try {
      try {
        await api("/api/admin/settings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(settings)
        });
      } catch (error) {
        if (!window.MemoryStore) throw error;
        await window.MemoryStore.saveSettings(settings);
      }
      if (pendingAudio) {
        try {
          await api("/api/admin/audio", {
            method: "POST",
            headers: { "Content-Type": pendingAudio.type, "X-File-Name": encodeURIComponent(pendingAudio.name) },
            body: pendingAudio
          });
        } catch (error) {
          if (!window.MemoryStore) throw error;
          await window.MemoryStore.saveSettings({ audioBlob: pendingAudio, audioName: pendingAudio.name });
        }
      } else if (removeSavedAudio) {
        try {
          await api("/api/admin/audio", { method: "DELETE" });
        } catch (error) {
          if (!window.MemoryStore) throw error;
          await window.MemoryStore.saveSettings({ audioBlob: null, audioName: "" });
        }
      }
      byId("save-status").textContent = "Đã lưu.";
      toast("Đã lưu thay đổi trên máy chủ.");
      pendingAudio = null;
      removeSavedAudio = false;
      byId("audio-file").value = "";
      await loadSettings();
    } catch (error) {
      byId("save-status").textContent = "Không thể lưu.";
      toast("Bộ nhớ trình duyệt có thể đã đầy. Hãy thử tệp nhỏ hơn.");
      console.error(error);
    }
  });

  byId("logout-button").addEventListener("click", async () => {
    try { await api("/api/admin/logout", { method: "POST" }); } catch {}
    window.location.replace("/");
  });

  Promise.all([loadSettings(), renderPhotos()]).catch((error) => {
    toast(error.message || "Không thể kết nối máy chủ.");
    console.error(error);
  });
})();