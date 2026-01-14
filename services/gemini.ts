
import { GoogleGenAI } from "@google/genai";

export async function removeLogoFromImage(base64Image: string, mimeType: string): Promise<string> {
  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
  
  // Refined prompt for NotebookLM logo removal from a corner patch
  const prompt = "This is a patch from the bottom-right corner of a document. Please remove the 'NotebookLM' logo and its circular wave icon. Ensure the area where the logo was is filled seamlessly with the solid background color. CRITICAL: Do not modify any other part of this image. Preserve all surrounding details exactly.";
  
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash-image',
      contents: {
        parts: [
          {
            inlineData: {
              data: base64Image.split(',')[1],
              mimeType: mimeType,
            },
          },
          {
            text: prompt
          },
        ],
      },
      config: {
        imageConfig: {
          aspectRatio: "16:9" // The patch is also extracted at 16:9 for consistency
        }
      }
    });

    if (!response.candidates || response.candidates.length === 0) {
      throw new Error("The AI model did not provide any candidates.");
    }

    const candidate = response.candidates[0];
    if (!candidate.content || !candidate.content.parts) {
      throw new Error("Response candidate is missing content parts.");
    }

    let resultBase64 = "";
    let reason = "";

    for (const part of candidate.content.parts) {
      if (part.inlineData) {
        resultBase64 = `data:${mimeType};base64,${part.inlineData.data}`;
        break;
      } else if (part.text) {
        reason += part.text;
      }
    }

    if (!resultBase64) {
      const errorMessage = reason 
        ? `No image returned. AI response: "${reason}"` 
        : "No image part was found in the AI response.";
      throw new Error(errorMessage);
    }

    return resultBase64;
  } catch (error: any) {
    if (error.message?.includes("Requested entity was not found")) {
      throw new Error("API_KEY_INVALID");
    }
    throw error;
  }
}
