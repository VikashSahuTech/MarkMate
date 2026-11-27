import { Type } from '@google/genai';

/**
 * Gemini Structured Output schema for grading handwritten answer sheets.
 * Guarantees deterministic JSON matching the MarkMate review UI.
 */
export const GRADING_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    student_identifier: {
      type: Type.STRING,
      description: 'Student name or roll number if visible on the sheet, otherwise "Unknown Student".',
    },
    detected_languages: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Languages detected in the handwritten answers, e.g. ["English", "Hindi"] or ["English", "Kannada"].',
    },
    questions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          question_id: {
            type: Type.STRING,
            description: 'Question identifier matching the rubric, e.g. "Q1", "Q2".',
          },
          transcribed_answer: {
            type: Type.STRING,
            description: 'Faithful transcription of the student handwriting in original script/language.',
          },
          quoted_evidence: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Exact short lines/phrases quoted from the student answer that justify the score.',
          },
          score: {
            type: Type.NUMBER,
            description: 'Awarded marks for this question (0 to max_score).',
          },
          max_score: {
            type: Type.NUMBER,
            description: 'Maximum possible marks for this question from the rubric.',
          },
          confidence: {
            type: Type.STRING,
            description: 'One of "high", "medium", or "low" based on handwriting legibility and rubric clarity.',
          },
          feedback: {
            type: Type.STRING,
            description: 'Short, specific, encouraging feedback for the student (1-2 sentences).',
          },
          weak_topics: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Specific concepts missed or partially understood in this answer.',
          },
        },
        required: [
          'question_id',
          'transcribed_answer',
          'quoted_evidence',
          'score',
          'max_score',
          'confidence',
          'feedback',
          'weak_topics',
        ],
      },
    },
    overall_weak_topics: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Deduplicated list of the student weak topics across the whole sheet.',
    },
    overall_summary: {
      type: Type.STRING,
      description: 'Concise 2-sentence summary of strengths and focus areas for the student.',
    },
  },
  required: [
    'student_identifier',
    'detected_languages',
    'questions',
    'overall_weak_topics',
    'overall_summary',
  ],
};

/**
 * Default rubrics pre-seeded for Indian classrooms & the 1-day live demo.
 */
export const DEFAULT_RUBRICS = [
  {
    id: 'rubric-science-bio-10',
    title: 'Class 10 Science — Life Processes (Photosynthesis & Respiration)',
    subject: 'Science',
    language_hint: 'English / Hindi / Kannada (code-mixed allowed)',
    questions: [
      {
        question_id: 'Q1',
        prompt: 'Define autotrophic nutrition with one example.',
        max_score: 2,
        criteria: '1 mark for organisms making their own food from simple inorganic substances (CO2, water); 1 mark for valid example (green plants / algae).',
      },
      {
        question_id: 'Q2',
        prompt: 'Explain photosynthesis and state its balanced chemical equation or key steps.',
        max_score: 5,
        criteria: '2 marks for chlorophyll absorbing light energy & converting CO2 + H2O into glucose + O2; 2 marks for mentioning light/dark reactions or stomata/chloroplast; 1 mark for equation or clear summary.',
      },
      {
        question_id: 'Q3',
        prompt: 'Differentiate between aerobic and anaerobic respiration (any 3 points).',
        max_score: 3,
        criteria: '1 mark per accurate comparison point: oxygen requirement, end products (CO2+H2O vs lactic acid/ethanol), and energy yield.',
      },
    ],
  },
  {
    id: 'rubric-social-mixed',
    title: 'Class 9 Social Science — Water Resources (Multilingual)',
    subject: 'Social Science',
    language_hint: 'Mixed English + Hindi or Kannada',
    questions: [
      {
        question_id: 'Q1',
        prompt: 'Why is rainwater harvesting important in India?',
        max_score: 4,
        criteria: '2 marks for groundwater recharge & reducing runoff; 2 marks for addressing seasonal monsoon variability / water scarcity.',
      },
      {
        question_id: 'Q2',
        prompt: 'Name two traditional rainwater harvesting systems in India.',
        max_score: 2,
        criteria: '1 mark each for valid traditional systems (e.g., Khadins, Johads, Tankas, Kulhs, Kere/Baoris).',
      },
    ],
  },
];
