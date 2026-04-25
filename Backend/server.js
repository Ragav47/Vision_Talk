require("dotenv").config();
const express = require("express");
const cors = require("cors");
const multer = require("multer");
const axios = require("axios");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "../frontend")));

// Multer setup — stores uploaded images in /uploads temporarily
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadDir = path.join(__dirname, "uploads");
    if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir);
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    cb(null, Date.now() + path.extname(file.originalname));
  },
});
const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB max
  fileFilter: (req, file, cb) => {
    const allowed = ["image/jpeg", "image/png", "image/gif", "image/webp"];
    if (allowed.includes(file.mimetype)) cb(null, true);
    else cb(new Error("Only image files are allowed (JPEG, PNG, GIF, WEBP)"));
  },
});

// ─── CHAT ENDPOINT ────────────────────────────────────────────────────────────
// Accepts: multipart/form-data with optional image + message + conversation history
app.post("/api/chat", upload.single("image"), async (req, res) => {
  try {
    const { message, history } = req.body;
    const imageFile = req.file;

    if (!message && !imageFile) {
      return res.status(400).json({ error: "Please provide a message or an image." });
    }

    // Parse conversation history (sent as JSON string from frontend)
    let conversationHistory = [];
    if (history) {
      try {
        conversationHistory = JSON.parse(history);
      } catch {
        conversationHistory = [];
      }
    }

    // Build the user content array
    const userContent = [];

    // If image is uploaded, convert to base64 and add to content
    if (imageFile) {
      const imageData = fs.readFileSync(imageFile.path);
      const base64Image = imageData.toString("base64");
      const mimeType = imageFile.mimetype;

      userContent.push({
        type: "image_url",
        image_url: {
          url: `data:${mimeType};base64,${base64Image}`,
        },
      });

      // Clean up temp file
      fs.unlinkSync(imageFile.path);
    }

    // Add text message
    userContent.push({
      type: "text",
      text: message || "Please describe this image in detail.",
    });

    // Build full messages array with history + new user message
    const messages = [
      {
        role: "system",
        content:
          "You are Vision Talk, an intelligent and friendly AI assistant specialized in analyzing images and answering questions about them. When an image is shared, provide a thorough, clear, and engaging description covering what you see — objects, people, colors, setting, mood, and any text. For follow-up questions, refer back to the image context and give precise, helpful answers. Be conversational, warm, and insightful.",
      },
      ...conversationHistory,
      {
        role: "user",
        content: userContent,
      },
    ];

    // Call Groq API
    const response = await axios.post(
      "https://api.groq.com/openai/v1/chat/completions",
      {
        model: "meta-llama/llama-4-scout-17b-16e-instruct",
        messages,
        max_tokens: 1024,
        temperature: 0.7,
      },
      {
        headers: {
          Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
          "Content-Type": "application/json",
        },
      }
    );

    const reply = response.data.choices[0].message.content;
    res.json({ reply });
  } catch (error) {
    console.error("API Error:", error.response?.data || error.message);

    if (error.response?.status === 401) {
      return res.status(401).json({ error: "Invalid API key. Please check your .env file." });
    }
    if (error.response?.status === 429) {
      return res.status(429).json({ error: "Rate limit reached. Please wait a moment and try again." });
    }

    res.status(500).json({
      error: error.response?.data?.error?.message || "Something went wrong. Please try again.",
    });
  }
});

// Health check
app.get("/api/health", (req, res) => {
  res.json({ status: "Vision Talk server is running!" });
});

// Start server
app.listen(PORT, () => {
  console.log(`\n🚀 Vision Talk server running at http://localhost:${PORT}`);
  console.log(`📷 Ready to analyze images!\n`);
});
