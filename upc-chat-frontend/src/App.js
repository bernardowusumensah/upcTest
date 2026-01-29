import React, { useState, useRef, useEffect } from "react";

export default function App() {
  const [messages, setMessages] = useState([
    { id: 0, from: "bot", text: "Hi! Upload a UPC barcode image or type a message." }
  ]);
  const [input, setInput] = useState("");
  const fileInputRef = useRef();

  const addMessage = (from, text) => {
    setMessages((msgs) => [...msgs, { id: msgs.length, from, text }]);
  };

  const sendMessage = async (text, file) => {
    const formData = new FormData();
    if (file) formData.append("image", file);
    else formData.append("text", text);

    try {
      const res = await fetch("http://localhost:1337/api/chat", {
        method: "POST",
        body: formData
      });
      const data = await res.json();

      if (data.success) {
        if (file) {
          addMessage("user", "Sent an image.");
          addMessage("bot", data.botReply || "Scanned the UPC for you!");
        } else {
          addMessage("user", text);
          addMessage("bot", data.botReply);
        }
      } else {
        addMessage("bot", "Sorry, I couldn't process that.");
      }
    } catch {
      addMessage("bot", "Server error.");
    }
  };

  const handleSendClick = () => {
    if (!input.trim()) return;
    sendMessage(input);
    setInput("");
  };

  const handleFileChange = (e) => {
    const file = e.target.files[0];
    if (file) sendMessage("", file);
    e.target.value = null;
  };

  // Auto scroll to bottom
  const chatEndRef = useRef();
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  return (
    <div style={{ maxWidth: 600, margin: "20px auto", fontFamily: "Arial" }}>
      <h2>UPC Chatbot</h2>
      <div
        style={{
          border: "1px solid #ccc",
          height: 400,
          padding: 10,
          overflowY: "auto",
          backgroundColor: "#f9f9f9"
        }}
      >
        {messages.map(({ id, from, text }) => (
          <div
            key={id}
            style={{
              textAlign: from === "user" ? "right" : "left",
              margin: "8px 0"
            }}
          >
            <span
              style={{
                display: "inline-block",
                padding: "8px 12px",
                borderRadius: 16,
                backgroundColor: from === "user" ? "#4caf50" : "#eee",
                color: from === "user" ? "white" : "black",
                maxWidth: "70%",
                wordBreak: "break-word"
              }}
            >
              {text}
            </span>
          </div>
        ))}
        <div ref={chatEndRef} />
      </div>

      <div style={{ marginTop: 10, display: "flex", gap: 10 }}>
        <input
          type="text"
          placeholder="Type a message"
          style={{ flexGrow: 1, padding: 8 }}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleSendClick()}
        />
        <button onClick={handleSendClick}>Send</button>
        <input
          type="file"
          accept="image/*"
          style={{ display: "none" }}
          ref={fileInputRef}
          onChange={handleFileChange}
        />
        <button onClick={() => fileInputRef.current.click()}>Upload UPC</button>
      </div>
    </div>
  );
}
