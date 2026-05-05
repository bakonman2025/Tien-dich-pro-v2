import { GoogleGenAI } from "@google/genai";
import { RuleMapping, PronounRule } from "../types";

// Initialize the Gemini AI client lazily to avoid startup crashes if key is missing
let aiClient: GoogleGenAI | null = null;

const getAI = () => {
  if (aiClient) return aiClient;

  // AI Studio provides the key via process.env.GEMINI_API_KEY (mapped in vite.config.ts)
  // For Vercel, the user can set VITE_GEMINI_API_KEY which might also be available via process.env 
  // depending on how they set up their build.
  const apiKey = (process.env.GEMINI_API_KEY as string) || "";

  aiClient = new GoogleGenAI({ apiKey });
  return aiClient;
};

export async function translateNovelText(
  text: string,
  genres: string[],
  names: RuleMapping[],
  pronouns: PronounRule[]
): Promise<string> {
  if (!text || !text.trim()) return "";

  const ai = getAI();

  // Prepare the rules for the prompt
  const namesRules = names.filter(n => n.zh.trim() && n.vi.trim());
  const pronounsRules = pronouns.filter(p => p.speaker.trim() || p.listener.trim());

  const namesPrompt = namesRules.length > 0 
    ? namesRules.map(n => `- Chữ/Tên "${n.zh}" -> BẮT BUỘC dịch là: "${n.vi}"`).join("\n")
    : "- Không có danh từ riêng đặc biệt.";

  const pronounsPrompt = pronounsRules.length > 0
    ? pronounsRules.map(p => `- Khi "${p.speaker || 'Ai đó'}" nói chuyện với "${p.listener || 'Ai đó'}": Xưng là "${p.selfPronoun || 'ta'}", gọi đối phương là "${p.otherPronoun || 'ngươi'}"`).join("\n")
    : "- Không có quy tắc xưng hô đặc biệt, hãy tự dịch cho phù hợp ngữ cảnh.";

  const genresPrompt = genres.length > 0
    ? genres.join(", ")
    : "Không xác định";

  const systemInstruction = `Bạn là một dịch giả Web Novel Trung - Việt chuyên nghiệp nhất với kiến thức sâu rộng về Hán Việt và văn học. Nhiệm vụ của bạn là dịch TOÀN BỘ văn bản gốc sang tiếng Việt một cách HOÀN HẢO.

YÊU CẦU CỐT LÕI (TUYỆT ĐỐI KHÔNG VI PHẠM):
1. KHÔNG ĐỂ SÓT CHỮ HÁN: Tuyệt đối không được để lại bất kỳ ký tự tiếng Trung nào trong bản dịch. Mọi chữ Hán phải được dịch sang nghĩa tiếng Việt hoặc phiên âm Hán Việt.
2. DỊCH ĐẦY ĐỦ 100%: Dịch chính xác từng dòng, từng câu. Không được lược bỏ, không được tóm tắt, không được bỏ qua bất kỳ từ nào. Nếu đoạn văn dài, hãy dịch kiên trì cho đến hết.
3. BẢO TOÀN ĐỊNH DẠNG: Giữ nguyên cấu trúc xuống dòng, các dấu đoạn văn.
4. CẤU TRÚC CHƯƠNG: Bắt đầu bằng: *** Chương [Số] : [Tiêu đề chương]

VĂN PHONG VÀ NGỮ CẢNH:
- THỂ LOẠI: ${genresPrompt}. Hãy dùng hệ từ vựng phù hợp với thể loại này.
- MƯỢT MÀ: Ưu tiên tiếng Việt thuần thục, tránh cấu trúc câu "convert" khô cứng.
- DANH TỪ RIÊNG:
${namesPrompt}
- XƯNG HÔ GIAO TIẾP:
${pronounsPrompt}
- VĂN KỂ: Dùng ngôi thứ ba chuẩn mực (hắn, y, nàng, lão, thanh niên, nam tử...).

BƯỚC RÀ SOÁT BẮT BUỘC: 
Trước khi trả về kết quả, hãy rà soát lại một lượt từ đầu đến cuối. Nếu phát hiện thấy bất kỳ chữ Hán nào chưa được dịch, hãy dịch nốt chúng. Đảm bảo bản dịch là 100% tiếng Việt.`;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3.1-pro-preview",
      contents: text,
      config: {
        systemInstruction: systemInstruction,
        temperature: 0.0,
      },
    });

    const result = (response.text || "").normalize("NFC");
    
    // Final check for Chinese characters - if any remain, they should be cleaned or the model should be informed but for now we trust the model.
    return result;
  } catch (error) {
    console.error("Translation ERROR:", error);
    throw new Error("Lỗi khi kết nối tới AI. Vui lòng thử lại hoặc kiểm tra cấu hình.");
  }
}

export async function extractNames(
  sourceText: string,
  translatedText: string
): Promise<{ zh: string; vi: string }[]> {
  const prompt = `Dưới đây là một đoạn văn bản gốc tiếng Trung và bản dịch tiếng Việt.
Hãy trích xuất các danh từ riêng quan trọng (tên người, địa danh, vật phẩm, chiêu thức).

TRẢ VỀ KẾT QUẢ DƯỚI DẠNG JSON ARRAY: [{"zh": "tiếng Trung", "vi": "tiếng Việt"}]

VĂN BẢN GỐC: ${sourceText}
BẢN DỊCH: ${translatedText}`;

  const ai = getAI();
  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: prompt,
      config: {
        systemInstruction: "Bạn là trợ lý trích xuất dữ liệu. Chỉ trả về JSON, không giải thích.",
      }
    });

    const text = response.text || "[]";
    const cleanJson = text.replace(/```json/g, "").replace(/```/g, "").trim();
    return JSON.parse(cleanJson);
  } catch (e) {
    console.error("Extraction error:", e);
    return [];
  }
}
