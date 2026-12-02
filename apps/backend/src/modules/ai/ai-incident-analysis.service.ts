import { BadRequestException, Injectable } from '@nestjs/common';
import { ReportCategory } from '@todanpho/shared';
import {
  AnalyzeIncidentImageDto,
  GenerateIncidentDraftDto,
} from './dto/ai-incident.dto';

export type AiSeverityHint = 'LOW' | 'MEDIUM' | 'HIGH';
export type AiImageQuality = 'CLEAR' | 'BLURRY' | 'UNCERTAIN';

export interface DetectedIncidentIssue {
  tempId: string;
  category: ReportCategory;
  title: string;
  description: string;
  confidence: number;
  suggestedSeverity: AiSeverityHint;
  needsConfirmation: true;
}

export interface AnalyzeIncidentImageResult {
  success: boolean;
  imageQuality: AiImageQuality;
  qualityReason?: string;
  requiresRetake: boolean;
  detectedIssues: DetectedIncidentIssue[];
  additionalQuestions: string[];
  errorCode?: string;
  message?: string;
}

export interface GeneratedIncidentDraft {
  title: string;
  content: string;
  category: ReportCategory;
  suggestedSeverity: AiSeverityHint;
}

const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const VALID_CATEGORIES = new Set<string>(Object.values(ReportCategory));
const VALID_SEVERITIES = new Set<string>(['LOW', 'MEDIUM', 'HIGH']);

@Injectable()
export class AiIncidentAnalysisService {
  private getGeminiConfig() {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    const models = process.env.GEMINI_MODEL?.trim()
      ? [process.env.GEMINI_MODEL.trim()]
      : ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.6-flash'];
    return { apiKey, models };
  }

  async analyzeImage(dto: AnalyzeIncidentImageDto): Promise<AnalyzeIncidentImageResult> {
    const mimeType = (dto.mimeType || 'image/jpeg').toLowerCase().trim();
    if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
      throw new BadRequestException(
        'Định dạng ảnh không hợp lệ. Chỉ hỗ trợ JPG, PNG, WEBP, HEIC.',
      );
    }

    const cleanBase64 = dto.imageBase64
      .replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '')
      .trim();

    if (!cleanBase64 || !/^[A-Za-z0-9+/=\r\n]+$/.test(cleanBase64)) {
      throw new BadRequestException('Dữ liệu hình ảnh base64 không hợp lệ.');
    }

    const approxBytes = Math.floor((cleanBase64.length * 3) / 4);
    if (approxBytes > MAX_IMAGE_BYTES) {
      throw new BadRequestException('Ảnh vượt quá kích thước tối đa 6MB.');
    }

    const { apiKey, models } = this.getGeminiConfig();
    if (!apiKey) {
      return {
        success: false,
        imageQuality: 'UNCERTAIN',
        requiresRetake: false,
        detectedIssues: [],
        additionalQuestions: [],
        errorCode: 'GEMINI_NOT_CONFIGURED',
        message:
          'Dịch vụ AI phân tích ảnh chưa được cấu hình. Bạn có thể tự chọn vấn đề và nhập mô tả.',
      };
    }

    const userNote = dto.userNote?.trim();
    const prompt = [
      'Bạn là trợ lý AI phân tích ảnh hiện trường cho ứng dụng Tổ dân phố thông minh Việt Nam.',
      'Nhiệm vụ: Quan sát khách quan bức ảnh người dân gửi và gợi ý các vấn đề có thể cần phản ánh.',
      userNote ? `Ghi chú người dân cung cấp: "${userNote}".` : '',
      'QUY TẮC BẮT BUỘC:',
      '- KHÔNG tự kết luận sự cố đã được xác minh.',
      '- KHÔNG tự bịa địa chỉ, tên đường, GPS, thời gian, nguyên nhân hay mức độ thiệt hại.',
      '- KHÔNG tự tạo thông tin người chịu trách nhiệm hay trạng thái tiếp nhận/xử lý.',
      '- Dùng ngôn ngữ thận trọng như "có dấu hiệu", "ghi nhận hình ảnh", tiếng Việt rõ ràng, dễ đọc.',
      '- Nếu ảnh quá mờ, tối hoặc không rõ sự cố, đặt imageQuality="BLURRY" hoặc "UNCERTAIN" và để detectedIssues=[].',
      'Trả về JSON thuần (không markdown) đúng cấu trúc:',
      '{',
      '  "imageQuality": "CLEAR" | "BLURRY" | "UNCERTAIN",',
      '  "qualityReason": "string ngắn nếu ảnh mờ/không rõ, ngược lại chuỗi rỗng",',
      '  "detectedIssues": [',
      '    {',
      '      "category": "ROAD | DRAINAGE | TREE | INFRASTRUCTURE | SANITATION | SECURITY | LIGHTING | OTHER",',
      '      "title": "tiêu đề ngắn <= 90 ký tự",',
      '      "description": "mô tả khách quan <= 240 ký tự chỉ từ những gì thấy trong ảnh",',
      '      "confidence": 0.0 đến 1.0,',
      '      "suggestedSeverity": "LOW" | "MEDIUM" | "HIGH"',
      '    }',
      '  ],',
      '  "additionalQuestions": ["1-3 câu hỏi ngắn giúp người dân bổ sung thông tin thực tế"]',
      '}',
    ]
      .filter(Boolean)
      .join('\n');

    const normalizedMime = mimeType === 'image/jpg' ? 'image/jpeg' : mimeType;

    for (const model of models) {
      try {
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey,
            },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    { text: prompt },
                    { inlineData: { mimeType: normalizedMime, data: cleanBase64 } },
                  ],
                },
              ],
              generationConfig: {
                responseMimeType: 'application/json',
                temperature: 0.2,
              },
            }),
            signal: AbortSignal.timeout(15000),
          },
        );

        if (!resp.ok) continue;
        const json: any = await resp.json();
        const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!text) continue;

        const parsed = this.safeJsonParse(text);
        if (!parsed) continue;

        return this.validateAnalysisOutput(parsed);
      } catch {
        // Thử model tiếp theo
      }
    }

    return {
      success: false,
      imageQuality: 'UNCERTAIN',
      requiresRetake: false,
      detectedIssues: [],
      additionalQuestions: [],
      errorCode: 'AI_UNAVAILABLE',
      message:
        'Không thể kết nối dịch vụ AI lúc này. Bạn có thể chụp lại ảnh hoặc tự nhập nội dung phản ánh.',
    };
  }

  validateAnalysisOutput(raw: Record<string, unknown>): AnalyzeIncidentImageResult {
    const rawQuality = typeof raw.imageQuality === 'string' ? raw.imageQuality.toUpperCase() : 'CLEAR';
    const imageQuality: AiImageQuality =
      rawQuality === 'BLURRY' || rawQuality === 'UNCERTAIN' ? rawQuality : 'CLEAR';

    const qualityReason =
      typeof raw.qualityReason === 'string' ? raw.qualityReason.trim().slice(0, 200) : '';

    const rawIssues = Array.isArray(raw.detectedIssues) ? raw.detectedIssues : [];
    const detectedIssues: DetectedIncidentIssue[] = [];

    for (let i = 0; i < Math.min(rawIssues.length, 5); i++) {
      const item = rawIssues[i];
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;

      const title = typeof obj.title === 'string' ? obj.title.trim().slice(0, 120) : '';
      const description =
        typeof obj.description === 'string' ? obj.description.trim().slice(0, 300) : '';
      if (!title || !description) continue;

      const rawCat = typeof obj.category === 'string' ? obj.category.toUpperCase().trim() : 'OTHER';
      const category = VALID_CATEGORIES.has(rawCat)
        ? (rawCat as ReportCategory)
        : ReportCategory.OTHER;

      const rawConf = typeof obj.confidence === 'number' ? obj.confidence : 0.7;
      const confidence = Math.max(0, Math.min(1, Number(rawConf.toFixed(2))));

      const rawSev =
        typeof obj.suggestedSeverity === 'string'
          ? obj.suggestedSeverity.toUpperCase().trim()
          : 'MEDIUM';
      const suggestedSeverity: AiSeverityHint = VALID_SEVERITIES.has(rawSev)
        ? (rawSev as AiSeverityHint)
        : 'MEDIUM';

      detectedIssues.push({
        tempId: `issue-${i + 1}`,
        category,
        title,
        description,
        confidence,
        suggestedSeverity,
        needsConfirmation: true,
      });
    }

    const rawQuestions = Array.isArray(raw.additionalQuestions) ? raw.additionalQuestions : [];
    const additionalQuestions = rawQuestions
      .filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
      .slice(0, 3)
      .map((q) => q.trim().slice(0, 160));

    const requiresRetake = imageQuality !== 'CLEAR' || detectedIssues.length === 0;

    return {
      success: true,
      imageQuality,
      qualityReason: qualityReason || undefined,
      requiresRetake,
      detectedIssues,
      additionalQuestions,
    };
  }

  async generateDraft(dto: GenerateIncidentDraftDto): Promise<GeneratedIncidentDraft> {
    const primary = dto.confirmedIssues[0];
    const location = dto.locationName?.trim();
    const userNote = dto.userNote?.trim();

    const deterministic = this.buildDeterministicDraft(dto);

    const { apiKey, models } = this.getGeminiConfig();
    if (!apiKey) {
      return deterministic;
    }

    const issuesText = dto.confirmedIssues
      .map((it, idx) => `${idx + 1}. [${it.category}] ${it.title}: ${it.description}`)
      .join('\n');

    const prompt = [
      'Bạn là trợ lý soạn nội dung phản ánh cho người dân Tổ dân phố Việt Nam (lịch sự, rõ ràng, dễ hiểu cho người lớn tuổi).',
      'CHỈ sử dụng đúng thông tin đã xác nhận sau đây, TUYỆT ĐỐI KHÔNG tự bịa địa chỉ, thời gian, nguyên nhân hay thiệt hại:',
      `Các vấn đề người dân đã xác nhận:\n${issuesText}`,
      location ? `Vị trí người dân đã xác nhận: "${location}".` : 'Vị trí: chưa cung cấp (không được tự bịa địa chỉ).',
      userNote ? `Ghi chú thêm của người dân: "${userNote}".` : '',
      'Trả về JSON thuần:',
      '{ "title": "tiêu đề ngắn <= 90 ký tự", "content": "nội dung phản ánh lịch sự <= 450 ký tự gửi Ban điều hành Tổ dân phố kiểm tra hiện trạng và phối hợp xử lý" }',
    ]
      .filter(Boolean)
      .join('\n');

    for (const model of models) {
      try {
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey,
            },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
            }),
            signal: AbortSignal.timeout(8000),
          },
        );
        if (!resp.ok) continue;
        const json: any = await resp.json();
        const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
        const parsed = text ? this.safeJsonParse(text) : null;
        if (
          parsed &&
          typeof parsed.title === 'string' &&
          parsed.title.trim() &&
          typeof parsed.content === 'string' &&
          parsed.content.trim()
        ) {
          return {
            title: parsed.title.trim().slice(0, 140),
            content: parsed.content.trim().slice(0, 1000),
            category: primary.category,
            suggestedSeverity: primary.suggestedSeverity ?? 'MEDIUM',
          };
        }
      } catch {
        // Fallback sang mẫu chuẩn chỉ từ dữ liệu đã xác nhận
      }
    }

    return deterministic;
  }

  private buildDeterministicDraft(dto: GenerateIncidentDraftDto): GeneratedIncidentDraft {
    const primary = dto.confirmedIssues[0];
    const location = dto.locationName?.trim();
    const userNote = dto.userNote?.trim();

    const title =
      dto.confirmedIssues.length === 1
        ? primary.title.slice(0, 120)
        : `Phản ánh ${dto.confirmedIssues.length} vấn đề: ${primary.title}`.slice(0, 120);

    const summaryLines = dto.confirmedIssues.map((it) => it.description.trim()).join(' ');
    const parts = [
      location
        ? `Tại ${location}, hình ảnh ghi nhận: ${summaryLines}`
        : `Hình ảnh ghi nhận: ${summaryLines}`,
      userNote ? `Thông tin bổ sung: ${userNote}.` : '',
      'Kính đề nghị Tổ dân phố kiểm tra hiện trạng và phối hợp với đơn vị có thẩm quyền để có phương án xử lý.',
    ].filter(Boolean);

    return {
      title,
      content: parts.join(' ').slice(0, 1000),
      category: primary.category,
      suggestedSeverity: primary.suggestedSeverity ?? 'MEDIUM',
    };
  }

  private safeJsonParse(rawText: string): Record<string, unknown> | null {
    try {
      const cleaned = rawText
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      const parsed = JSON.parse(cleaned);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
}

