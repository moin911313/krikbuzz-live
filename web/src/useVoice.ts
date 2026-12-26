import { useEffect, useRef, useState } from 'react';

// Voice for "Ask the match", with what the browser already has. Speech becomes
// text, and the text goes the same way as a typed question, with the same checks.
// Our server never gets any sound.

// TypeScript does not know this part of the browser yet, so this is what we use.
type Recognition = {
  lang: string;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
};
type VoiceWindow = { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };

const { SpeechRecognition, webkitSpeechRecognition } = window as unknown as VoiceWindow;
const RecognitionClass = SpeechRecognition ?? webkitSpeechRecognition;

const problems: Record<string, string> = {
  'not-allowed': 'The microphone is blocked. Allow it in the browser settings, or type your question.',
  'service-not-allowed': 'Voice does not work in this browser. Type your question instead.',
  'audio-capture': 'No microphone found. Type your question instead.',
  'no-speech': 'I did not hear anything. Tap the microphone and try again.',
  network: 'Voice needs internet. Check your connection and try again.',
  aborted: '', // we stopped it ourselves
};

type Handlers = {
  onWords: (text: string) => void; // while the fan is still speaking
  onQuestion: (text: string) => void; // the fan is done
  onProblem: (message: string) => void;
};

export function useVoice({ onWords, onQuestion, onProblem }: Handlers) {
  const [listening, setListening] = useState(false);
  const current = useRef<Recognition | null>(null);

  useEffect(
    () => () => {
      current.current?.abort();
      window.speechSynthesis?.cancel();
    },
    [],
  );

  function listen() {
    if (!RecognitionClass) return;
    if (listening) return current.current?.stop(); // a second tap means "done"
    window.speechSynthesis?.cancel(); // or it would hear the last answer
    // iPhones speak later only if something was spoken during a tap.
    window.speechSynthesis?.speak(new SpeechSynthesisUtterance(''));

    const recognition = new RecognitionClass();
    let words = '';
    recognition.lang = navigator.language.startsWith('hi') ? 'hi-IN' : 'en-IN';
    recognition.interimResults = true;
    recognition.onresult = ({ results }) => {
      words = Array.from(results, (result) => result[0]!.transcript).join(' ').trim();
      onWords(words);
    };
    recognition.onerror = ({ error }) => {
      words = '';
      onProblem(problems[error] ?? 'Voice did not work. Type your question instead.');
    };
    // Always comes last, also after an error.
    recognition.onend = () => {
      setListening(false);
      if (words) onQuestion(words.slice(0, 200));
    };
    current.current = recognition;
    onProblem('');
    try {
      recognition.start();
      setListening(true);
    } catch {
      onProblem('Voice did not start. Try again.');
    }
  }

  function speak(text: string) {
    if (!window.speechSynthesis) return;
    const speech = new SpeechSynthesisUtterance(text);
    speech.lang = /\p{Script=Devanagari}/u.test(text) ? 'hi-IN' : 'en-IN';
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(speech);
  }

  return { supported: RecognitionClass !== undefined, listening, listen, speak };
}
