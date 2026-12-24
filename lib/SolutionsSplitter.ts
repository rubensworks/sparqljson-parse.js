/**
 * Splits the solutions off a SPARQL JSON results stream, and passes on the other text.
 *
 * Solutions are parsed in bulk by the native JSON parser, which is much faster than tokenizing them in JavaScript.
 * For this, only the end of the last complete solution in the received text has to be found.
 * This end is guessed first, as searching for it is slower than parsing, and parsing fails if the guess is wrong.
 *
 * If solutions can not be parsed, all remaining text is passed on,
 * so that the receiver reports the error, or accepts the solutions if it is more lenient.
 * The receiver must then ignore the null value that stands in for the solutions that were split off before,
 * if {@link SolutionsSplitter#splitOffSolutions} is true.
 */
export class SolutionsSplitter {
  // Otherwise, a byte order mark is removed at the start of each chunk that follows a chunk not decoded as a stream
  private readonly decoder = new TextDecoder('utf-8', { ignoreBOM: true });
  private readonly handlers: ISolutionsSplitterHandlers;
  private state: 'head' | 'solutions' | 'rest' = 'head';
  /**
   * The received text that was not passed on yet.
   */
  private text = '';
  /**
   * The position up to where the end of a solution was searched, and the nesting depth at that position.
   */
  private position = 0;
  private depth = 0;
  private guessEnds = true;
  private foundSolution = false;

  public constructor(handlers: ISolutionsSplitterHandlers) {
    this.handlers = handlers;
  }

  /**
   * If solutions were split off.
   */
  public get splitOffSolutions(): boolean {
    return this.foundSolution;
  }

  public write(chunk: Uint8Array | string): void {
    if (chunk.length === 0) {
      return;
    }
    // Decoding as a stream is slower, and only needed if the chunk may end within a character
    const text = typeof chunk === 'string' ?
      chunk :
      // eslint-disable-next-line unicorn/prefer-at
      this.decoder.decode(chunk, { stream: chunk[chunk.length - 1] > 127 });
    if (this.state === 'rest') {
      this.handlers.text(text);
      return;
    }
    this.text += text;
    if (this.state === 'head') {
      this.findSolutionsStart();
    }
    if (this.state === 'solutions') {
      this.splitSolutions();
    }
  }

  /**
   * Pass on the remaining text, once the stream has ended.
   */
  public end(): void {
    this.text += this.decoder.decode();
    this.passRest();
  }

  /**
   * Pass on the text up to the start of the solutions, and stop there if it is found.
   */
  protected findSolutionsStart(): void {
    const pattern = /"bindings"[\t\n\r ]*:[\t\n\r ]*\[/u;
    for (let match = pattern.exec(this.text); match; match = pattern.exec(this.text)) {
      const end = match.index + match[0].length;
      this.handlers.text(this.text.slice(0, end));
      this.text = this.text.slice(end);
      if (this.handlers.isAtSolutionsStart()) {
        this.state = 'solutions';
        return;
      }
    }
    // The end is kept, as the start of the solutions may be split over chunks
    let passed = this.text.length - KEPT_HEAD_LENGTH;
    if (passed > 0) {
      // Surrogate pairs are not split, as these are passed on as UTF-8
      if (this.text.codePointAt(passed - 1)! > 0xFF_FF) {
        passed--;
      }
      this.handlers.text(this.text.slice(0, passed));
      this.text = this.text.slice(passed);
    }
  }

  /**
   * Split off all complete solutions in the current text.
   */
  protected splitSolutions(): void {
    if (this.guessEnds) {
      const end = SolutionsSplitter.guessSolutionsEnd(this.text);
      let solutions: unknown[] | undefined;
      try {
        solutions = this.parseSolutions(end);
      } catch {
        this.guessEnds = false;
      }
      if (solutions) {
        this.consumeSolutions(end, solutions);
      }
    }
    // After a correct guess, this usually only scans the start of an incomplete solution
    if (this.state === 'solutions') {
      const end = this.findSolutionsEnd();
      let solutions: unknown[];
      try {
        solutions = this.parseSolutions(end);
      } catch {
        this.passRest();
        return;
      }
      this.consumeSolutions(end, solutions);
    }
  }

  /**
   * Parse the solutions up to the given position in the current text.
   * @param end A position between solutions, or at the end of the solutions.
   */
  protected parseSolutions(end: number): unknown[] {
    if (end === 0) {
      return [];
    }
    // The placeholder stands in for the solutions before, so that a comma must follow these
    const solutions = JSON.parse(`[${this.foundSolution ? 'null' : ''}${this.text.slice(0, end)}]`);
    return this.foundSolution ? solutions.slice(1) : solutions;
  }

  /**
   * Pass on the given solutions, and only keep the text after these.
   * @param end The position up to where the solutions were parsed.
   * @param solutions The parsed solutions.
   */
  protected consumeSolutions(end: number, solutions: unknown[]): void {
    if (end > 0) {
      this.text = this.text.slice(end);
      this.position = 0;
      this.depth = 0;
    }
    if (solutions.length > 0) {
      this.foundSolution = true;
    }
    for (const solution of solutions) {
      this.handlers.solution(solution);
    }
    // Either the solutions end here, or they are invalid
    const next = this.text.codePointAt(0);
    if (next === CHAR_SQUARE_CLOSE || next === CHAR_CURLY_CLOSE) {
      this.passRest();
    }
  }

  /**
   * Pass on all text from now on.
   */
  protected passRest(): void {
    if (this.state === 'solutions' && this.foundSolution) {
      // The placeholder keeps the text valid, as a comma may follow the solutions that were split off
      this.text = `null${this.text}`;
    }
    this.state = 'rest';
    const text = this.text;
    this.text = '';
    this.handlers.text(text);
  }

  /**
   * Guess the end position of the last complete solution, without considering that braces may occur in strings.
   * @param text A text that starts between two solutions.
   * @return The end position, or 0 if there likely is no complete solution.
   */
  protected static guessSolutionsEnd(text: string): number {
    const arrayEnd = text.lastIndexOf(']');
    if (arrayEnd >= 0 && /^\][\t\n\r ]*\}[\t\n\r ]*\}[\t\n\r ]*$/u.test(text.slice(arrayEnd))) {
      return arrayEnd;
    }
    // Solutions that are not empty end with the closing brace of a term and their own closing brace
    let end = text.lastIndexOf('}');
    while (end > 0) {
      const previous = text.lastIndexOf('}', end - 1);
      if (previous >= 0 && text.slice(previous + 1, end).trim().length === 0) {
        return end + 1;
      }
      end = previous;
    }
    return 0;
  }

  /**
   * Find the end position of the last complete solution,
   * or the position of the closing bracket of the solutions if it was received.
   * @return The position, or 0 if there is no complete solution.
   */
  protected findSolutionsEnd(): number {
    const text = this.text;
    let end = 0;
    for (; this.position < text.length; this.position++) {
      switch (text.codePointAt(this.position)) {
        case CHAR_QUOTE: {
          const stringEnd = SolutionsSplitter.findStringEnd(text, this.position);
          if (stringEnd < 0) {
            return end;
          }
          this.position = stringEnd;
          break;
        }
        case CHAR_CURLY_OPEN:
        case CHAR_SQUARE_OPEN:
          this.depth++;
          break;
        case CHAR_CURLY_CLOSE:
        case CHAR_SQUARE_CLOSE:
          if (this.depth === 0) {
            return this.position;
          }
          if (--this.depth === 0) {
            end = this.position + 1;
          }
          break;
        default:
      }
    }
    return end;
  }

  /**
   * Find the closing quote of a JSON string.
   * @param text A text.
   * @param start The position of the opening quote.
   * @return The position of the closing quote, or -1 if the string is not complete.
   */
  protected static findStringEnd(text: string, start: number): number {
    let end = start;
    let escapes: number;
    do {
      end = text.indexOf('"', end + 1);
      escapes = 0;
      while (text.codePointAt(end - 1 - escapes) === CHAR_BACKSLASH) {
        escapes++;
      }
    } while (escapes % 2 === 1);
    return end;
  }
}

/**
 * The maximum length of the text that may precede the opening bracket of the solutions, from the bindings key on.
 * If the start of the solutions is split over chunks at a longer distance, solutions are not split off.
 */
const KEPT_HEAD_LENGTH = 64;

const CHAR_QUOTE = 34;
const CHAR_SQUARE_OPEN = 91;
const CHAR_BACKSLASH = 92;
const CHAR_SQUARE_CLOSE = 93;
const CHAR_CURLY_OPEN = 123;
const CHAR_CURLY_CLOSE = 125;

export interface ISolutionsSplitterHandlers {
  /**
   * Receives the text that is not split off as solutions, in order.
   */
  text: (text: string) => void;
  /**
   * Receives each parsed solution, in order.
   */
  solution: (solution: unknown) => void;
  /**
   * If all text that was passed on so far ends at the opening bracket of the solutions.
   */
  isAtSolutionsStart: () => boolean;
}
