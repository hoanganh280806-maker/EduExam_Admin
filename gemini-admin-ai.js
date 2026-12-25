// gemini-admin-ai.js
(function (global) {
  const DEFAULT_MODEL = "gemini-3.5-flash-lite";
  const FALLBACK_MODELS = [
    "gemini-3.5-flash-lite",
    "gemini-2.5-flash-lite",
    "gemini-2.5-flash",
  ];
  const ENDPOINT_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
  const RETRYABLE_STATUS = new Set([404, 429, 500, 502, 503, 504]);

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  class GeminiAdminAI {
    constructor({ apiKey, model = DEFAULT_MODEL, timeoutMs = 45000, maxRetriesPerModel = 2 } = {}) {
      this.apiKey = (apiKey || "").trim();
      this.model = (model || DEFAULT_MODEL).trim();
      this.timeoutMs = timeoutMs;
      this.maxRetriesPerModel = maxRetriesPerModel;
    }

    setApiKey(key) {
      this.apiKey = (key || "").trim();
    }

    setModel(model) {
      this.model = (model || DEFAULT_MODEL).trim();
    }

    async listModels() {
      if (!this.apiKey) {
        throw new Error("Thiếu Gemini API Key.");
      }
      const url = `${ENDPOINT_BASE}?key=${encodeURIComponent(this.apiKey)}`;
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error?.message || `Gemini HTTP ${res.status}`);
      }
      return (data.models || [])
        .filter((m) => Array.isArray(m.supportedGenerationMethods) ? m.supportedGenerationMethods.includes("generateContent") : true)
        .map((m) => String(m.name || "").replace(/^models\//, ""));
    }

    async #request(contents, { systemInstruction, responseMimeType = "text/plain", responseSchema, temperature = 0.4 } = {}) {
      if (!this.apiKey) {
        throw new Error("Thiếu Gemini API Key.");
      }

      const candidates = [this.model, ...FALLBACK_MODELS.filter((m) => m !== this.model)];
      let lastError = null;

      for (let mIdx = 0; mIdx < candidates.length; mIdx++) {
        const modelName = candidates[mIdx];

        for (let attempt = 0; attempt <= this.maxRetriesPerModel; attempt++) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), this.timeoutMs);

          const body = {
            contents,
            generationConfig: {
              temperature,
              responseMimeType,
              ...(responseSchema ? { responseSchema } : {}),
            },
          };

          if (systemInstruction) {
            body.systemInstruction = { parts: [{ text: systemInstruction }] };
          }

          try {
            const url = `${ENDPOINT_BASE}/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(this.apiKey)}`;
            const res = await fetch(url, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
              signal: controller.signal,
            });

            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
              const msg = data?.error?.message || `Gemini HTTP ${res.status}`;
              lastError = new Error(`[${modelName}] ${msg}`);

              const isModelUnavailable = res.status === 404 || /no longer available|not found/i.test(msg);
              const isRetryable =
                isModelUnavailable ||
                RETRYABLE_STATUS.has(res.status) ||
                /high demand|overloaded|unavailable|quota|rate|try again/i.test(msg);

              if (!isRetryable) {
                throw lastError;
              }

              if (isModelUnavailable) {
                break;
              }

              if (attempt < this.maxRetriesPerModel) {
                await sleep(800 * Math.pow(2, attempt) + Math.floor(Math.random() * 300));
                continue;
              }
              break;
            }

            this.model = modelName;
            const text = data?.candidates?.[0]?.content?.parts
              ?.map((p) => p.text || "")
              .join("")
              .trim();

            if (!text) {
              throw new Error(`[${modelName}] Gemini không trả về nội dung.`);
            }

            return responseMimeType === "application/json" ? JSON.parse(text) : text;
          } catch (err) {
            if (err?.name === "AbortError") {
              lastError = new Error(`[${modelName}] Hết thời gian chờ (${this.timeoutMs}ms).`);
              if (attempt < this.maxRetriesPerModel) {
                await sleep(800 * (attempt + 1));
                continue;
              }
            } else {
              if (lastError !== err) lastError = err;
              if (!/high demand|overloaded|unavailable|quota|rate|try again|HTTP 429|HTTP 50[0234]/i.test(err.message || "")) {
                throw err;
              }
            }
          } finally {
            clearTimeout(timer);
          }
        }
      }

      throw lastError || new Error("Không có model Gemini khả dụng.");
    }

    async #fileToPart(file) {
      const mime = file.type || "";
      const name = (file.name || "").toLowerCase();

      if (mime === "application/pdf" || name.endsWith(".pdf")) {
        const base64 = await this.#readBase64(file);
        return { inlineData: { mimeType: "application/pdf", data: base64 } };
      }

      if (name.endsWith(".docx") && global.mammoth) {
        const arrayBuffer = await file.arrayBuffer();
        const { value } = await global.mammoth.extractRawText({ arrayBuffer });
        const cleaned = value.replace(/\n{3,}/g, "\n\n").trim();
        return { text: `[Nội dung file ${file.name}]\n${cleaned.slice(0, 60000)}` };
      }

      const text = await file.text();
      return { text: `[Nội dung file ${file.name}]\n${text.slice(0, 60000)}` };
    }

    #readBase64(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
    }

    // 1. AI tạo đề thi từ PDF/Word
    async generateExamFromFile(file, { subject = "Tổng hợp", questionCount = 10, format = "trắc nghiệm + tự luận" } = {}) {
      const filePart = await this.#fileToPart(file);
      const schema = {
        type: "OBJECT",
        properties: {
          title: { type: "STRING" },
          subject: { type: "STRING" },
          questions: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                id: { type: "INTEGER" },
                type: { type: "STRING" },
                level: { type: "STRING" },
                prompt: { type: "STRING" },
                options: { type: "ARRAY", items: { type: "STRING" } },
                answer: { type: "STRING" },
                explanation: { type: "STRING" },
              },
              required: ["id", "type", "level", "prompt", "answer"],
            },
          },
        },
        required: ["title", "questions"],
      };

      return this.#request(
        [
          {
            role: "user",
            parts: [
              filePart,
              {
                text: `Hãy tạo đề thi môn ${subject}, khoảng ${questionCount} câu, định dạng ${format}, bám sát tài liệu đính kèm. Trả về JSON đúng schema.`,
              },
            ],
          },
        ],
        {
          systemInstruction: "Bạn là chuyên gia ra đề thi chuẩn hóa cho hệ thống quản lý khảo thí.",
          responseMimeType: "application/json",
          responseSchema: schema,
          temperature: 0.35,
        }
      );
    }

    // 2. AI tạo câu hỏi theo độ khó
    async generateQuestionsByDifficulty({ topic, chapter, subject, counts = { easy: 3, medium: 3, hard: 2 } }) {
      const prompt = [
        `Môn: ${subject || "Chưa rõ"}`,
        `Chương: ${chapter || "Chưa rõ"}`,
        `Chủ đề: ${topic}`,
        `Số lượng: Nhận biết=${counts.easy ?? 0}, Thông hiểu=${counts.medium ?? 0}, Vận dụng/Vận dụng cao=${counts.hard ?? 0}.`,
        "Mỗi câu có 4 lựa chọn A/B/C/D (nếu trắc nghiệm), đáp án đúng và lời giải ngắn gọn.",
      ].join("\n");

      return this.#request([{ role: "user", parts: [{ text: prompt }] }], {
        systemInstruction: "Tạo ngân hàng câu hỏi chính xác, rõ ràng, không lặp ý. Trả về JSON mảng `questions`.",
        responseMimeType: "application/json",
        temperature: 0.5,
      });
    }

    // 3. AI phân tích kết quả
    async analyzeResults({ examTitle, submissions }) {
      return this.#request(
        [
          {
            role: "user",
            parts: [
              {
                text: `Đề thi: ${examTitle}\nDữ liệu bài làm (JSON):\n${JSON.stringify(submissions).slice(0, 80000)}`,
              },
            ],
          },
        ],
        {
          systemInstruction:
            "Phân tích phổ điểm lớp, nhóm học lực, câu sai nhiều nhất, lỗ hổng kiến thức và đề xuất phụ đạo cho từng học sinh yếu/nổi bật. Trình bày Markdown gọn, có bảng.",
          temperature: 0.25,
        }
      );
    }

    // 4. AI chấm tự luận
    async gradeEssay({ question, rubric, referenceAnswer, studentAnswer, maxScore = 10 }) {
      const schema = {
        type: "OBJECT",
        properties: {
          score: { type: "NUMBER" },
          maxScore: { type: "NUMBER" },
          breakdown: { type: "ARRAY", items: { type: "STRING" } },
          feedback: { type: "STRING" },
          needsHumanReview: { type: "BOOLEAN" },
        },
        required: ["score", "maxScore", "feedback", "needsHumanReview"],
      };

      return this.#request(
        [
          {
            role: "user",
            parts: [
              {
                text: [
                  `Thang điểm tối đa: ${maxScore}`,
                  `Câu hỏi: ${question}`,
                  `Rubric / Tiêu chí: ${rubric || "Theo đáp án tham chiếu"}`,
                  `Đáp án tham chiếu: ${referenceAnswer || "Không có"}`,
                  `Bài làm học sinh: ${studentAnswer}`,
                ].join("\n"),
              },
            ],
          },
        ],
        {
          systemInstruction: "Chấm tự luận công bằng, bám sát rubric, chỉ ra ý đúng/thiếu. Đặt needsHumanReview=true nếu mơ hồ hoặc có dấu hiệu sao chép.",
          responseMimeType: "application/json",
          responseSchema: schema,
          temperature: 0.15,
        }
      );
    }

    // 5. AI phát hiện bất thường
    async detectAnomalies(examTelemetry) {
      const schema = {
        type: "OBJECT",
        properties: {
          overallRisk: { type: "STRING" },
          flaggedStudents: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                studentId: { type: "STRING" },
                studentName: { type: "STRING" },
                riskLevel: { type: "STRING" },
                reasons: { type: "ARRAY", items: { type: "STRING" } },
                recommendedAction: { type: "STRING" },
              },
              required: ["studentId", "riskLevel", "reasons"],
            },
          },
        },
        required: ["overallRisk", "flaggedStudents"],
      };

      return this.#request(
        [
          {
            role: "user",
            parts: [{ text: `Log phiên thi (JSON):\n${JSON.stringify(examTelemetry).slice(0, 80000)}` }],
          },
        ],
        {
          systemInstruction:
            "Phát hiện bất thường trong thi cử (rời tab liên tục, nộp bài quá nhanh so với độ dài, IP/thiết bị đổi bất thường, chuỗi trả lời trùng khớp). Không kết luận tuyệt đối, luôn gắn mức độ rủi ro.",
          responseMimeType: "application/json",
          responseSchema: schema,
          temperature: 0.1,
        }
      );
    }
  }

  global.EduExamAI = {
    GeminiAdminAI,
    mount(container, options = {}) {
      const el = typeof container === "string" ? document.querySelector(container) : container;
      if (!el) throw new Error("Không tìm thấy container mount AI.");
      const client = new GeminiAdminAI(options);
      el.dataset.aiReady = "true";
      return client;
    },
  };
})(window);