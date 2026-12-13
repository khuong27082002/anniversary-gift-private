(function () {
  const starterPhotos = [
    { src: "https://images.unsplash.com/photo-1516589178581-6cd7833ae3b2?auto=format&fit=crop&w=700&q=85", caption: "Bên nhau là nhà" },
    { src: "https://images.unsplash.com/photo-1522673607200-164d1b6ce486?auto=format&fit=crop&w=700&q=85", caption: "Một ngày thật vui" },
    { src: "https://images.unsplash.com/photo-1511895426328-dc8714191300?auto=format&fit=crop&w=700&q=85", caption: "Mình và những chuyến đi" }
  ];
  const byId = (id) => document.getElementById(id);
  const intro = byId("intro");
  const gift = byId("gift");
  let toastTimer;
  let memoryAnimationId = 0;
  let memoryPosition = 0;

  function toast(message) {
    const element = byId("toast-message");
    element.textContent = message;
    element.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => element.classList.remove("is-visible"), 2600);
  }

  function moveNoButton() {
    const button = byId("no-click");
    const margin = 14;
    const maxX = Math.max(margin, window.innerWidth - button.offsetWidth - margin);
    const maxY = Math.max(margin, window.innerHeight - button.offsetHeight - margin);
    button.style.left = `${margin + Math.random() * (maxX - margin)}px`;
    button.style.top = `${margin + Math.random() * (maxY - margin)}px`;
    button.style.bottom = "auto";
    button.style.transform = "none";
  }

  function addMemoryCard(photo, index) {
    const card = document.createElement("article");
    card.className = "memory-card";
    const image = document.createElement("img");
    image.decoding = "async";
    image.src = photo.image ? URL.createObjectURL(photo.image) : (photo.url || photo.src);
    image.alt = photo.caption || `Kỉ niệm ${index + 1}`;
    image.loading = "lazy";
    const caption = document.createElement("span");
    caption.className = "memory-caption";
    caption.textContent = photo.caption || "Một ngày bên nhau";
    card.append(image, caption);
    return card;
  }

  function startMemoryLine() {
    cancelAnimationFrame(memoryAnimationId);
    const track = byId("memory-track");
    if (!track.children.length) return;

    const halfWidth = track.scrollWidth / 2;
    if (!halfWidth) return;

    if (memoryPosition <= -halfWidth) memoryPosition = 0;
    const speed = window.innerWidth < 700 ? 0.42 : 0.34;

    const move = () => {
      memoryPosition -= speed;
      if (memoryPosition <= -halfWidth) memoryPosition = 0;
      track.style.transform = `translate3d(${memoryPosition}px, 0, 0)`;
      memoryAnimationId = requestAnimationFrame(move);
    };

    track.classList.add("is-js-running");
    track.style.willChange = "transform";
    memoryAnimationId = requestAnimationFrame(move);
  }

  async function renderMemories() {
    let uploaded = [];
    if (window.MemoryStore) {
      try { uploaded = await window.MemoryStore.getPhotos(); } catch (_) {}
    }
    const memories = uploaded.length ? uploaded : starterPhotos;
    const track = byId("memory-track");
    track.replaceChildren();
    [...memories, ...memories].forEach((photo, index) => track.append(addMemoryCard(photo, index % memories.length)));
    byId("photo-count").textContent = String(memories.length);
    memoryPosition = 0;
    track.classList.add("is-js-running");
    setTimeout(startMemoryLine, 50);
  }

  async function loadGift() {
    intro.classList.add("d-none");
    gift.classList.remove("d-none");
    window.scrollTo(0, 0);
    let settings = {};
    if (window.MemoryStore) {
      try { settings = await window.MemoryStore.getSettings(); } catch (_) {}
    }
    const startDate = settings.startDate ? new Date(`${settings.startDate}T00:00:00`) : null;
    const days = startDate ? Math.max(0, Math.floor((new Date() - startDate) / 86400000)) : 0;
    byId("days-count").textContent = days.toLocaleString("vi-VN");
    byId("counter-date").textContent = startDate ? `từ ngày ${new Intl.DateTimeFormat("vi-VN").format(startDate)}` : "thêm ngày bắt đầu trong trang quản trị nhé";
    byId("letter-message").textContent = settings.letter || "Cảm ơn em đã đến bên anh, cùng anh đi qua những ngày bình thường và biến chúng thành điều đặc biệt. Anh mong mình sẽ còn nắm tay nhau qua thật nhiều mùa nữa. Yêu em, hôm nay và cả những ngày sau.";
    byId("letter-signature").textContent = settings.signature || "Anh";
    byId("track-name").textContent = settings.songName || "Một giai điệu dành riêng cho hai ta";
    const artwork = byId("record-artwork");
    const record = byId("play-music");
    if (settings.coverUrl) {
      artwork.src = settings.coverUrl;
      artwork.classList.remove("d-none");
      record.classList.add("has-artwork");
      artwork.onerror = () => {
        artwork.classList.add("d-none");
        record.classList.remove("has-artwork");
      };
    }
    const audio = byId("love-audio");
    if (settings.audioUrl) audio.src = settings.audioUrl;
    else if (settings.audioBlob) audio.src = URL.createObjectURL(settings.audioBlob);
    await renderMemories();
  }

  byId("open-gift").addEventListener("click", loadGift);
  byId("no-click").addEventListener("click", moveNoButton);
  byId("play-music").addEventListener("click", async () => {
    const audio = byId("love-audio");
    if (!audio.src) { toast("Anh chưa thêm bài hát cho chúng mình."); return; }
    try {
      if (audio.paused) await audio.play(); else audio.pause();
      byId("play-music").setAttribute("aria-label", audio.paused ? "Phát nhạc" : "Tạm dừng nhạc");
      byId("player-hint").textContent = audio.paused ? "CHẠM ĐỂ PHÁT" : "ĐANG PHÁT";
      document.querySelector(".record-player").classList.toggle("is-playing", !audio.paused);
    } catch (error) { toast("Trình duyệt không thể phát tệp nhạc này."); }
  });
  byId("love-audio").addEventListener("ended", () => document.querySelector(".record-player").classList.remove("is-playing"));

  const overlay = byId("letter-modal");
  function closeLetter() { overlay.classList.remove("is-open"); overlay.setAttribute("aria-hidden", "true"); }
  byId("open-letter").addEventListener("click", () => { overlay.classList.add("is-open"); overlay.setAttribute("aria-hidden", "false"); });
  byId("close-letter").addEventListener("click", closeLetter);
  overlay.addEventListener("click", (event) => { if (event.target === overlay) closeLetter(); });
  document.addEventListener("keydown", (event) => { if (event.key === "Escape") closeLetter(); });

})();