(function () {
  const form = document.getElementById("login-form");
  const errorMessage = document.getElementById("login-error");

  fetch("/api/admin/session", { credentials: "same-origin" })
    .then((response) => response.json())
    .then((session) => { if (session.authenticated) window.location.replace("/admin"); })
    .catch(() => { errorMessage.textContent = "Không thể kết nối máy chủ."; });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = form.querySelector("button[type=submit]");
    submit.disabled = true;
    errorMessage.textContent = "";
    try {
      const response = await fetch("/api/admin/login", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: document.getElementById("username").value,
          password: document.getElementById("password").value
        })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Đăng nhập thất bại.");
      window.location.replace("/admin");
    } catch (error) {
      errorMessage.textContent = error.message || "Không thể kết nối máy chủ.";
      submit.disabled = false;
    }
  });
})();