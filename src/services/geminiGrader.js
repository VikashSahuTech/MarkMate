import { GoogleGenAI } from '@google/genai';
import { config, GEMINI_KEY_HELP, isGeminiConfigured } from '../config.js';
import { GRADING_RESPONSE_SCHEMA } from '../schemas.js';

const SYSTEM_INSTRUCTION = `You are MarkMate, an expert, fair, and supportive Indian school grading assistant.
Your job is to read handwritten student answer sheets (which may be in English, Hindi, Kannada, or code-mixed English + Hindi/Kannada) and grade each answer strictly against the teacher's rubric.

Rules:
1. Transcribe the student's handwriting faithfully in its original language/script.
2. Quote exact short lines or phrases from the student's answer in "quoted_evidence" to justify every mark awarded.
3. Never invent or hallucinate text that is not visible on the sheet. If handwriting is illegible or an answer is missing, set confidence to "low" and explain clearly in feedback.
4. Keep feedback concise (1-2 sentences), specific, and constructive for the student.
5. Tag specific missed concepts in "weak_topics" (short 2-4 word topic labels).
6. Score strictly within [0, max_score] for each question.`;

function buildRubricPrompt(rubric, teacherNotes = '') {
  const criteriaLines = rubric.questions
    .map(
      (q) =>
        `- ${q.question_id} (Max ${q.max_score} marks): ${q.prompt}\n  Rubric criteria: ${q.criteria}`
    )
    .join('\n');

  return `Grade the attached handwritten answer sheet against this rubric:

Rubric Title: ${rubric.title}
Subject: ${rubric.subject}
Language Hint: ${rubric.language_hint || 'English / Hindi / Kannada'}

Questions & Marking Criteria:
${criteriaLines}

${teacherNotes ? `Additional Teacher Notes: ${teacherNotes}` : ''}

Return structured JSON matching the required schema.`;
}

/**
 * Grade a handwritten answer sheet image using Gemini Multimodal API.
 */
export async function gradeAnswerSheet({
  imageBuffer,
  mimeType,
  rubric,
  teacherNotes = '',
  apiKey = '',
}) {
  const key = (apiKey || '').trim() || (isGeminiConfigured() ? config.geminiApiKey : '');
  if (!key) {
    throw new GeminiKeyError(`No Gemini API key found. ${GEMINI_KEY_HELP}`);
  }

  const ai = new GoogleGenAI({ apiKey: key });

  let response;
  try {
    response = await requestGrade(ai, { imageBuffer, mimeType, rubric, teacherNotes });
  } catch (err) {
    const msg = String(err?.message || '');
    if (/\b(401|403)\b|API key not valid|API_KEY_INVALID|PERMISSION_DENIED|UNAUTHENTICATED/i.test(msg)) {
      throw new GeminiKeyError(`Your Gemini API key is invalid or expired. ${GEMINI_KEY_HELP}`);
    }
    if (isRetryableModelError(msg)) {
      throw new Error(
        'Gemini models are temporarily busy (high demand on free tier). Wait 10 seconds and click Grade again, or use Instant Preview.'
      );
    }
    throw err;
  }

  const rawText = response.text;
  if (!rawText) {
    throw new Error('Gemini returned an empty response.');
  }

  const parsed = JSON.parse(rawText);
  return normalizeGradeResult(parsed, rubric);
}

export class GeminiKeyError extends Error {
  constructor(message) {
    super(message);
    this.name = 'GeminiKeyError';
  }
}

const FALLBACK_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
  'gemini-4-neon',
  'gemini-3.5-flash',
  'gemini-flash-latest',
];

function isRetryableModelError(msg) {
  return /\b(404|429|503)\b|UNAVAILABLE|RESOURCE_EXHAUSTED|NOT_FOUND|high demand|overloaded/i.test(
    msg
  );
}

async function requestGrade(ai, { imageBuffer, mimeType, rubric, teacherNotes }) {
  const modelsToTry = [...new Set([config.geminiModel, ...FALLBACK_MODELS].filter(Boolean))];
  const contents = [
    {
      role: 'user',
      parts: [
        {
          inlineData: {
            mimeType,
            data: imageBuffer.toString('base64'),
          },
        },
        { text: buildRubricPrompt(rubric, teacherNotes) },
      ],
    },
  ];
  const generationConfig = {
    systemInstruction: SYSTEM_INSTRUCTION,
    responseMimeType: 'application/json',
    responseSchema: GRADING_RESPONSE_SCHEMA,
    temperature: 0.1,
  };

  let lastErr;
  for (const model of modelsToTry) {
    try {
      return await ai.models.generateContent({
        model,
        contents,
        config: generationConfig,
      });
    } catch (err) {
      lastErr = err;
      const msg = String(err?.message || '');
      if (!isRetryableModelError(msg)) {
        throw err;
      }
    }
  }

  throw lastErr;
}

/**
 * Ensures scores stay within rubric bounds and totals are computed consistently.
 */
export function normalizeGradeResult(result, rubric) {
  const maxByQuestion = new Map(rubric.questions.map((q) => [q.question_id, q.max_score]));

  const questions = (result.questions || []).map((q) => {
    const rubricMax = maxByQuestion.get(q.question_id) ?? q.max_score ?? 5;
    const boundedScore = Math.max(0, Math.min(rubricMax, Number(q.score) || 0));
    const confidence = ['high', 'medium', 'low'].includes(q.confidence) ? q.confidence : 'medium';

    return {
      question_id: q.question_id,
      transcribed_answer: q.transcribed_answer || '',
      quoted_evidence: Array.isArray(q.quoted_evidence) ? q.quoted_evidence : [],
      score: boundedScore,
      max_score: rubricMax,
      confidence,
      feedback: q.feedback || '',
      weak_topics: Array.isArray(q.weak_topics) ? q.weak_topics : [],
    };
  });

  const totalScore = questions.reduce((sum, q) => sum + q.score, 0);
  const maxTotalScore = questions.reduce((sum, q) => sum + q.max_score, 0);

  return {
    student_identifier: result.student_identifier || 'Unknown Student',
    detected_languages: Array.isArray(result.detected_languages)
      ? result.detected_languages
      : ['English'],
    questions,
    overall_weak_topics: Array.isArray(result.overall_weak_topics)
      ? result.overall_weak_topics
      : [],
    overall_summary: result.overall_summary || '',
    total_score: totalScore,
    max_total_score: maxTotalScore,
  };
}

/**
 * Generates realistic demo grading output for instant UI testing without an API key.
 */
export function generateDemoGrade(rubric, variant = 0) {
  const samples = [
    {
      student_identifier: 'Aarav Sharma (Roll #14)',
      detected_languages: ['English', 'Hindi'],
      questions: [
        {
          question_id: 'Q1',
          transcribed_answer:
            'Autotrophic nutrition is when organisms make their own food using CO2 and sunlight. Example: Green plants (हरे पौधे).',
          quoted_evidence: [
            'make their own food using CO2 and sunlight',
            'Example: Green plants (हरे पौधे)',
          ],
          score: 2,
          max_score: 2,
          confidence: 'high',
          feedback: 'Clear definition with inorganic inputs and a valid example.',
          weak_topics: [],
        },
        {
          question_id: 'Q2',
          transcribed_answer:
            'Photosynthesis is the process where chlorophyll in leaves absorbs sunlight and converts CO2 and water into glucose and oxygen. Stomata help take in CO2. Equation: 6CO2 + 6H2O -> C6H12O6 + 6O2.',
          quoted_evidence: [
            'chlorophyll in leaves absorbs sunlight',
            'converts CO2 and water into glucose and oxygen',
            '6CO2 + 6H2O -> C6H12O6 + 6O2',
          ],
          score: 4,
          max_score: 5,
          confidence: 'high',
          feedback:
            'Great explanation and balanced equation! Briefly mention light vs. dark reactions (chloroplast) for full marks.',
          weak_topics: ['Light-Independent Reactions'],
        },
        {
          question_id: 'Q3',
          transcribed_answer:
            'Aerobic needs oxygen, anaerobic does not. Aerobic gives CO2 + water, anaerobic gives lactic acid in muscles. Aerobic releases more energy.',
          quoted_evidence: [
            'Aerobic needs oxygen, anaerobic does not',
            'anaerobic gives lactic acid in muscles',
            'Aerobic releases more energy',
          ],
          score: 3,
          max_score: 3,
          confidence: 'high',
          feedback: 'All three key comparison points are accurate and concise.',
          weak_topics: [],
        },
      ],
      overall_weak_topics: ['Light-Independent Reactions'],
      overall_summary:
        'Strong conceptual clarity across all answers. Review the two stages of photosynthesis (light and dark reactions) to reach 10/10.',
    },
    {
      student_identifier: 'Ananya Rao (Roll #08)',
      detected_languages: ['English', 'Kannada'],
      questions: [
        {
          question_id: 'Q1',
          transcribed_answer:
            'ಹಸಿರು ಸಸ್ಯಗಳು (green plants) prepare own food by photosynthesis.',
          quoted_evidence: ['ಹಸಿರು ಸಸ್ಯಗಳು (green plants) prepare own food'],
          score: 1.5,
          max_score: 2,
          confidence: 'medium',
          feedback:
            'Good example in Kannada and English; explicitly mention simple inorganic raw materials (CO2 and water).',
          weak_topics: ['Inorganic Raw Materials'],
        },
        {
          question_id: 'Q2',
          transcribed_answer:
            'Plants take sunlight using chlorophyll and make food (glucose). Water comes from roots. [Last line smudged near margin]',
          quoted_evidence: [
            'take sunlight using chlorophyll and make food (glucose)',
            'Water comes from roots',
          ],
          score: 2.5,
          max_score: 5,
          confidence: 'low',
          feedback:
            'Core idea is right, but CO2 intake, oxygen release, and the balanced equation are missing. Last line is smudged—please verify.',
          weak_topics: ['Balanced Chemical Equation', 'Light-Independent Reactions'],
        },
        {
          question_id: 'Q3',
          transcribed_answer:
            'Aerobic uses O2 and gives 38 ATP. Anaerobic happens without O2.',
          quoted_evidence: ['Aerobic uses O2 and gives 38 ATP', 'Anaerobic happens without O2'],
          score: 2,
          max_score: 3,
          confidence: 'high',
          feedback: 'Two solid points! Add the end-products difference (CO2+H2O vs lactic acid/ethanol).',
          weak_topics: ['Anaerobic End Products'],
        },
      ],
      overall_weak_topics: [
        'Balanced Chemical Equation',
        'Light-Independent Reactions',
        'Anaerobic End Products',
      ],
      overall_summary:
        'Good foundational understanding in mixed Kannada-English. Focus on writing complete chemical equations and end products in respiration.',
    },
  ];

  const chosen = samples[variant % samples.length];
  return normalizeGradeResult(chosen, rubric);
}
