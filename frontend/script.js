// ── Config ──────────────────────────────────────────────────────────
const API_URL = "http://localhost:3000/api/chat";

// ── State ───────────────────────────────────────────────────────────
let conversationHistory = []; // stores {role, content} pairs for multi-turn chat
let selectedImageFile = null; // the currently staged image file
let isLoading = false;        // prevents double-sending

// ── DOM Elements ────────────────────────────────────────────────────
const chatWindow     = document.getElementById("chatWindow");
const welcomeState   = document.getElementById("welcomeState");
const messageInput   = document.getElementById("messageInput");
const sendBtn        = document.getElementById("sendBtn");
const uploadBtn      = document.getElementById("uploadBtn");
const imageInput     = document.getElementById("imageInput");
const imagePreviewBar= document.getElementById("imagePreviewBar");
const imagePreview   = document.getElementById("imagePreview");
const previewFileName= document.getElementById("previewFileName");
const previewFileSize= document.getElementById("previewFileSize");
const removeImageBtn = document.getElementById("removeImageBtn");
const clearBtn       = document.getElementById("clearBtn");
const menuBtn        = document.getElementById("menuBtn");
const sidebar        = document.querySelector(".sidebar");

// ── Sidebar toggle (mobile) ──────────────────────────────────────────
menuBtn.addEventListener("click", () => {
  sidebar.classList.toggle("open");
});

document.addEventListener("click", (e) => {
  if (sidebar.classList.contains("open") &&
      !sidebar.contains(e.target) &&
      e.target !== menuBtn) {
    sidebar.classList.remove("open");
  }
});

// ── Image Upload ─────────────────────────────────────────────────────
uploadBtn.addEventListener("click", () => imageInput.click());

imageInput.addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;

  // Validate size (10MB max)
  if (file.size > 10 * 1024 * 1024) {
    showToast("Image too large. Please use an image under 10MB.", "error");
    return;
  }

  selectedImageFile = file;

  // Show preview bar
  const reader = new FileReader();
  reader.onload = (ev) => {
    imagePreview.src = ev.target.result;
    previewFileName.textContent = truncate(file.name, 30);
    previewFileSize.textContent = formatBytes(file.size);
    imagePreviewBar.style.display = "block";
  };
  reader.readAsDataURL(file);

  // Reset the input so the same file can be re-selected
  imageInput.value = "";
});

removeImageBtn.addEventListener("click", clearImageSelection);

function clearImageSelection() {
  selectedImageFile = null;
  imagePreviewBar.style.display = "none";
  imagePreview.src = "";
}

// ── Auto-resize Textarea ─────────────────────────────────────────────
messageInput.addEventListener("input", () => {
  messageInput.style.height = "auto";
  messageInput.style.height = Math.min(messageInput.scrollHeight, 160) + "px";
});

// ── Send on Enter (Shift+Enter = new line) ───────────────────────────
messageInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

sendBtn.addEventListener("click", sendMessage);

// ── Clear Conversation ───────────────────────────────────────────────
clearBtn.addEventListener("click", () => {
  if (conversationHistory.length === 0 && !selectedImageFile) return;

  conversationHistory = [];
  clearImageSelection();
  messageInput.value = "";
  messageInput.style.height = "auto";

  // Clear chat window and restore welcome state
  chatWindow.innerHTML = "";
  const welcome = document.createElement("div");
  welcome.className = "welcome-state";
  welcome.id = "welcomeState";
  welcome.innerHTML = `
    <div class="welcome-icon">
      <svg viewBox="0 0 80 80" fill="none" xmlns="http://www.w3.org/2000/svg">
        <circle cx="40" cy="40" r="36" stroke="currentColor" stroke-width="1.5" opacity="0.3"/>
        <circle cx="40" cy="40" r="24" stroke="currentColor" stroke-width="1.5" opacity="0.5"/>
        <circle cx="40" cy="40" r="10" fill="currentColor" opacity="0.8"/>
        <circle cx="40" cy="40" r="4" fill="white"/>
      </svg>
    </div>
    <h2 class="welcome-title">Drop an image to begin</h2>
    <p class="welcome-sub">I'll describe what I see and answer any questions you have about it.</p>
  `;
  chatWindow.appendChild(welcome);
});

// ── Main Send Function ───────────────────────────────────────────────
async function sendMessage() {
  if (isLoading) return;

  const text = messageInput.value.trim();

  // Must have at least an image or a message
  if (!text && !selectedImageFile) {
    showToast("Please type a message or upload an image.", "error");
    return;
  }

  // Hide welcome state on first message
  const welcome = document.getElementById("welcomeState");
  if (welcome) welcome.remove();

  const imageFileToSend = selectedImageFile;
  const messageText     = text;
  let imageDataURL      = null;

  // Get image data URL for display before clearing
  if (imageFileToSend) {
    imageDataURL = imagePreview.src;
  }

  // Clear inputs
  messageInput.value = "";
  messageInput.style.height = "auto";
  clearImageSelection();

  // Show user message in chat
  appendUserMessage(messageText, imageDataURL);

  // Add to history (text only — image is sent fresh each time)
  if (messageText) {
    conversationHistory.push({ role: "user", content: messageText });
  }

  // Show typing indicator
  const typingEl = appendTypingIndicator();
  setLoading(true);

  try {
    // Build FormData for the API call
    const formData = new FormData();
    if (messageText) formData.append("message", messageText);
    if (imageFileToSend) formData.append("image", imageFileToSend);

    // Send only the text part of history (not images, to save tokens)
    const textHistory = conversationHistory.slice(0, -1); // exclude the message we just added
    formData.append("history", JSON.stringify(textHistory));

    const response = await fetch(API_URL, {
      method: "POST",
      body: formData,
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Server error. Please try again.");
    }

    // Remove typing indicator and show AI reply
    typingEl.remove();
    appendAIMessage(data.reply);

    // Save AI reply to history
    conversationHistory.push({ role: "assistant", content: data.reply });

  } catch (error) {
    typingEl.remove();
    appendAIMessage(error.message, true);
    // Remove the failed user message from history
    if (messageText) conversationHistory.pop();
  } finally {
    setLoading(false);
  }
}

// ── Render Functions ─────────────────────────────────────────────────

function appendUserMessage(text, imageDataURL) {
  const msg = document.createElement("div");
  msg.className = "message user";

  let imageHTML = "";
  if (imageDataURL) {
    imageHTML = `<img class="bubble-image" src="${imageDataURL}" alt="Uploaded image" />`;
  }

  msg.innerHTML = `
    <div class="avatar">U</div>
    <div class="bubble">
      ${imageHTML}
      ${text ? `<span>${escapeHTML(text)}</span>` : ""}
    </div>
  `;

  chatWindow.appendChild(msg);
  scrollToBottom();
}

function appendAIMessage(text, isError = false) {
  const msg = document.createElement("div");
  msg.className = "message ai";

  msg.innerHTML = `
    <div class="avatar">👁</div>
    <div class="bubble ${isError ? "error-bubble" : ""}">
      ${formatMarkdown(text)}
    </div>
  `;

  chatWindow.appendChild(msg);
  scrollToBottom();
}

function appendTypingIndicator() {
  const msg = document.createElement("div");
  msg.className = "message ai";
  msg.innerHTML = `
    <div class="avatar">👁</div>
    <div class="bubble">
      <div class="typing-indicator">
        <span></span><span></span><span></span>
      </div>
    </div>
  `;
  chatWindow.appendChild(msg);
  scrollToBottom();
  return msg;
}

// ── Helpers ──────────────────────────────────────────────────────────

function setLoading(state) {
  isLoading = state;
  sendBtn.disabled = state;
  messageInput.disabled = state;
  uploadBtn.disabled = state;
}

function scrollToBottom() {
  chatWindow.scrollTo({ top: chatWindow.scrollHeight, behavior: "smooth" });
}

function escapeHTML(str) {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Very basic markdown → HTML (bold, italic, code, line breaks)
function formatMarkdown(text) {
  return escapeHTML(text)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/`(.+?)`/g, "<code style='background:rgba(255,255,255,0.08);padding:2px 6px;border-radius:4px;font-size:0.88em;'>$1</code>")
    .replace(/\n/g, "<br>");
}

function formatBytes(bytes) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

function truncate(str, max) {
  return str.length > max ? str.slice(0, max - 3) + "..." : str;
}

// Simple toast notification
function showToast(message, type = "info") {
  const existing = document.querySelector(".toast");
  if (existing) existing.remove();

  const toast = document.createElement("div");
  toast.className = "toast";
  toast.textContent = message;
  toast.style.cssText = `
    position: fixed;
    bottom: 100px;
    left: 50%;
    transform: translateX(-50%);
    background: ${type === "error" ? "rgba(248,113,113,0.15)" : "rgba(52,211,153,0.15)"};
    border: 1px solid ${type === "error" ? "rgba(248,113,113,0.4)" : "rgba(52,211,153,0.4)"};
    color: ${type === "error" ? "#f87171" : "#34d399"};
    padding: 10px 20px;
    border-radius: 100px;
    font-size: 0.85rem;
    font-family: 'DM Sans', sans-serif;
    z-index: 9999;
    animation: fadeIn 0.3s ease;
    backdrop-filter: blur(10px);
  `;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 3000);
}
