import { PassThrough, Readable } from 'node:stream';
import { arrayifyStream } from 'arrayify-stream';
import 'jest-rdf';
import { DataFactory } from 'rdf-data-factory';
import streamifyString = require('streamify-string');
import { SolutionsSplitter } from '../lib/SolutionsSplitter';
import { SparqlJsonParser } from '../lib/SparqlJsonParser';

const DF = new DataFactory();

describe('SparqlJsonParser', () => {
  describe('constructed without options', () => {
    const optionlessInstance = new SparqlJsonParser();

    it('should be a valid instance', () => {
      return expect(optionlessInstance).toBeInstanceOf(SparqlJsonParser);
    });

    it('should have the default data factory', () => {
      return expect((<any> optionlessInstance).dataFactory).toBeInstanceOf(DataFactory);
    });

    it('should not prefix variables with a question mark', () => {
      return expect((<any> optionlessInstance).prefixVariableQuestionMark).toBeFalsy();
    });
  });

  describe('constructed with empty options', () => {
    const optionsEmptyInstance = new SparqlJsonParser({});

    it('should be a valid instance', () => {
      return expect(optionsEmptyInstance).toBeInstanceOf(SparqlJsonParser);
    });

    it('should have the default data factory', () => {
      return expect((<any> optionsEmptyInstance).dataFactory).toBeInstanceOf(DataFactory);
    });

    it('should not prefix variables with a question mark', () => {
      return expect((<any> optionsEmptyInstance).prefixVariableQuestionMark).toBeFalsy();
    });
  });

  describe('constructed with options', () => {
    const optionsInstance = new SparqlJsonParser({ dataFactory: <any> 'abc', prefixVariableQuestionMark: true });

    it('should be a valid instance', () => {
      return expect(optionsInstance).toBeInstanceOf(SparqlJsonParser);
    });

    it('should have the default data factory', () => {
      return expect((<any> optionsInstance).dataFactory).toBe('abc');
    });

    it('should not prefix variables with a question mark', () => {
      return expect((<any> optionsInstance).prefixVariableQuestionMark).toBeTruthy();
    });
  });

  let parser;
  let parserLenient;

  beforeEach(() => {
    parser = new SparqlJsonParser({ prefixVariableQuestionMark: true, suppressMissingStreamResultsError: false });
    parserLenient = new SparqlJsonParser({
      prefixVariableQuestionMark: true,
      suppressMissingStreamResultsError: false,
      parseUnsupportedVersions: true,
    });
  });

  describe('#parseJsonResults', () => {
    it('should convert an empty SPARQL JSON response', () => {
      return expect(parser.parseJsonResults({ results: { bindings: []}})).toEqual([]);
    });

    it('should throw on an unsupported media type version', () => {
      return expect(() => parser.parseJsonResults({ results: { bindings: []}}, 'version-unknown'))
        .toThrow('Detected unsupported version as media type parameter: version-unknown');
    });

    it('should not throw on an unsupported media type version if parseUnsupportedVersions is true', () => {
      return expect(() => parserLenient.parseJsonResults({ results: { bindings: []}}, 'version-unknown'))
        .not.toThrow();
    });

    it('should convert a non-empty SPARQL JSON response', () => {
      return expect(parser.parseJsonResults({ results: { bindings: [
        { book: { type: 'uri', value: 'http://example.org/book/book1' }},
        { book: { type: 'uri', value: 'http://example.org/book/book2' }},
        { book: { type: 'uri', value: 'http://example.org/book/book3' }},
        { book: { type: 'uri', value: 'http://example.org/book/book4' }},
        { book: { type: 'uri', value: 'http://example.org/book/book5' }},
      ]}})).toEqual([
        { '?book': DF.namedNode('http://example.org/book/book1') },
        { '?book': DF.namedNode('http://example.org/book/book2') },
        { '?book': DF.namedNode('http://example.org/book/book3') },
        { '?book': DF.namedNode('http://example.org/book/book4') },
        { '?book': DF.namedNode('http://example.org/book/book5') },
      ]);
    });
  });

  describe('#parseJsonResultsStream', () => {
    it('should convert an empty SPARQL JSON response', async() => {
      return await expect(arrayifyStream(parser.parseJsonResultsStream(streamifyString(`
{
  "head": { "vars": [] },
  "results": {
    "bindings": []
  }
}
`)))).resolves.toEqual([]);
    });

    it('should throw on an unsupported media type version', async() => {
      return await expect(arrayifyStream(parser.parseJsonResultsStream(streamifyString(`
{
  "head": { "vars": [] },
  "results": {
    "bindings": []
  }
}
`), 'version-unknown'))).rejects.toThrow('Detected unsupported version as media type parameter: version-unknown');
    });

    it('should convert an empty SPARQL JSON response and emit the variables', async() => {
      const stream = parser.parseJsonResultsStream(streamifyString(`
{
  "head": { "vars": [] },
  "results": {
    "bindings": []
  }
}
`));
      return expect(new Promise(resolve => stream.on('variables', resolve))).resolves.toEqualRdfTermArray([
      ]);
    });

    it('should convert a more empty SPARQL JSON response and emit the variables', async() => {
      const stream = parser.parseJsonResultsStream(streamifyString(`
{
  "results": {
    "bindings": []
  }
}
`));
      return expect(new Promise(resolve => stream.on('variables', resolve))).resolves.toEqualRdfTermArray([
      ]);
    });

    it('should convert an empty SPARQL JSON response and emit the links', async() => {
      const stream = parser.parseJsonResultsStream(streamifyString(`
{
  "head": { "vars": [], "link": [ "http://example/dataset/metadata.ttl" ] },
  "results": {
    "bindings": []
  }
}
`));
      return expect(new Promise(resolve => stream.on('link', resolve)))
        .resolves.toEqual([ 'http://example/dataset/metadata.ttl' ]);
    });

    it('should convert an empty SPARQL JSON response and emit the version', async() => {
      const stream = parser.parseJsonResultsStream(streamifyString(`
{
  "head": { "vars": [], "version": "1.2" },
  "results": {
    "bindings": []
  }
}
`));
      return expect(new Promise(resolve => stream.on('version', resolve))).resolves.toBe('1.2');
    });

    it('should throw on an unknown SPARQL version', async() => {
      return expect(arrayifyStream(parser.parseJsonResultsStream(streamifyString(`
{
  "head": { "vars": [], "version": "1.2-unknown" },
  "results": {
    "bindings": []
  }
}
`)))).rejects.toThrow('Detected unsupported version: 1.2-unknown');
    });

    it('should convert a SPARQL JSON response', async() => {
      return await expect(arrayifyStream(parser.parseJsonResultsStream(streamifyString(`
{
  "head": { "vars": [ "book", "library" ] },
  "results": {
    "bindings": [
      { "book": { "type": "uri", "value": "http://example.org/book/book1" }, "library": { "type": "uri", "value": "http://example.org/book/library1" } },
      { "book": { "type": "uri", "value": "http://example.org/book/book2" }, "library": { "type": "uri", "value": "http://example.org/book/library2" } },
      { "book": { "type": "uri", "value": "http://example.org/book/book3" }, "library": { "type": "uri", "value": "http://example.org/book/library3" } },
      { "book": { "type": "uri", "value": "http://example.org/book/book4" }, "library": { "type": "uri", "value": "http://example.org/book/library4" } },
      { "book": { "type": "uri", "value": "http://example.org/book/book5" }, "library": { "type": "uri", "value": "http://example.org/book/library5" } }
    ]
  }
}
`)))).resolves.toEqual([
        { '?book': DF.namedNode('http://example.org/book/book1'), '?library': DF.namedNode('http://example.org/book/library1') },
        { '?book': DF.namedNode('http://example.org/book/book2'), '?library': DF.namedNode('http://example.org/book/library2') },
        { '?book': DF.namedNode('http://example.org/book/book3'), '?library': DF.namedNode('http://example.org/book/library3') },
        { '?book': DF.namedNode('http://example.org/book/book4'), '?library': DF.namedNode('http://example.org/book/library4') },
        { '?book': DF.namedNode('http://example.org/book/book5'), '?library': DF.namedNode('http://example.org/book/library5') },
      ]);
    });

    it('should convert a SPARQL JSON response and emit the variables', async() => {
      const stream = parser.parseJsonResultsStream(streamifyString(`
{
  "head": { "vars": [ "book", "library" ] },
  "results": {
    "bindings": [
      { "book": { "type": "uri", "value": "http://example.org/book/book1" }, "library": { "type": "uri", "value": "http://example.org/book/library1" } }
    ]
  }
}
`));
      return expect(new Promise(resolve => stream.on('variables', resolve))).resolves.toEqualRdfTermArray([
        DF.variable('book'),
        DF.variable('library'),
      ]);
    });

    it('should convert a SPARQL JSON response with nested triples', async() => {
      return await expect(arrayifyStream(parser.parseJsonResultsStream(streamifyString(`
{
  "head": { "vars": [ "book" ] },
  "results": {
    "bindings": [
      {
        "book": {
          "type": "triple",
          "value": {
             "subject": {
                "type": "uri",
                "value": "http://example.org/alice"
             },
             "predicate": {
                "type": "uri",
                "value": "http://example.org/name"
             },
             "object": {
                "type": "literal",
                "value": "Alice",
                "datatype": "http://www.w3.org/2001/XMLSchema#string"
             }
          }
        }
      }
    ]
  }
}
`)))).resolves.toEqual([
        {
          '?book': DF.quad(
            DF.namedNode('http://example.org/alice'),
            DF.namedNode('http://example.org/name'),
            DF.literal('Alice', DF.namedNode('http://www.w3.org/2001/XMLSchema#string')),
          ),
        },
      ]);
    });

    it('should emit an error on a SPARQL JSON response with invald nested triples', async() => {
      return expect(arrayifyStream(parser.parseJsonResultsStream(streamifyString(`
{
  "head": { "vars": [ "book" ] },
  "results": {
    "bindings": [
      {
        "book": {
          "type": "triple",
          "value": {
             "subject": {
                "type": "uri",
                "value": "http://example.org/alice"
             },
             "predicate": {
                "type": "uri",
                "value": "http://example.org/name"
             }
          }
        }
      }
    ]
  }
}
`)))).rejects.toThrow('Invalid quoted triple');
    });

    it('should reject a boolean payload', async() => {
      return expect(arrayifyStream(parser.parseJsonResultsStream(streamifyString(`{"head": {}, "boolean": true}`)))).rejects.toBeTruthy();
    });

    it('should reject an empty payload', async() => {
      return expect(arrayifyStream(parser.parseJsonResultsStream(streamifyString('{}')))).rejects.toBeTruthy();
    });

    it('should reject on an invalid JSON', async() => {
      return expect(arrayifyStream(parser.parseJsonResultsStream(streamifyString('{')))).rejects.toBeTruthy();
    });

    it('should emit an error on an erroring stream', async() => {
      const errorStream = new PassThrough();
      errorStream._read = () => errorStream.emit('error', new Error('Some stream error'));
      return expect(arrayifyStream(parser.parseJsonResultsStream(errorStream))).rejects.toBeTruthy();
    });

    it('should handle meadata in a SPARQL JSON response', async() => {
      const stream = parser.parseJsonResultsStream(streamifyString(`
{
  "head": { "vars": [ "book", "library" ] },
  "results": {
    "bindings": [
      { "book": { "type": "uri", "value": "http://example.org/book/book1" }, "library": { "type": "uri", "value": "http://example.org/book/library1" } }
    ]
  },
  "metadata": { "httpRequests": 0 }
}
`));
      return await expect(new Promise((resolve, reject) => {
        stream.on('metadata', resolve);
        stream.on('end', reject);
      })).resolves.toEqual({ httpRequests: 0 });
    });

    describe('for responses in chunks', () => {
      const document = `{
  "head": { "vars": [ "a", "b" ], "link": [ "\\"bindings\\": [" ], "bindings": [ {} ] },
  "results": {
    "distinct": false,
    "bindings": [
      { "a": { "type": "literal", "value": "}} ]}} \\" \\\\\\" \\\\ { [ é 😀 \\uFEFF\uFEFF 漢" } },
      {},
      {
        "a": { "type": "uri", "value": "http://example.org/a" },
        "b": { "type": "literal", "value": "b", "xml:lang": "en" }
      },
      { "a": { "type": "triple", "value": {
        "subject": { "type": "uri", "value": "s" },
        "predicate": { "type": "uri", "value": "p" },
        "object": { "type": "literal", "value": "}}" }
      } } }
    ]
  },
  "metadata": { "results": { "bindings": [ { "a": {} } ] } }
}
`;
      const bytes = Buffer.from(document);

      function chunk(buffer: Buffer, size: number): Buffer[] {
        const chunks: Buffer[] = [];
        for (let start = 0; start < buffer.length; start += size) {
          chunks.push(buffer.subarray(start, start + size));
        }
        return chunks;
      }

      function parseChunks(chunks: (Buffer | string)[], jsonParser = parser): Promise<any[]> {
        return arrayifyStream(jsonParser.parseJsonResultsStream(Readable.from(chunks, { objectMode: true })));
      }

      it('should parse a response split at any position', async() => {
        const expected = parser.parseJsonResults(JSON.parse(document));
        expect(expected).toHaveLength(4);
        for (let position = 0; position <= bytes.length; position++) {
          await expect(parseChunks([ bytes.subarray(0, position), bytes.subarray(position) ])).resolves
            .toEqual(expected);
        }
      });

      it('should parse a response in chunks of one byte', async() => {
        await expect(parseChunks(chunk(bytes, 1))).resolves
          .toEqual(parser.parseJsonResults(JSON.parse(document)));
      });

      it('should parse a response in string chunks', async() => {
        await expect(parseChunks([ ...document ])).resolves.toEqual(parser.parseJsonResults(JSON.parse(document)));
      });

      it('should emit the events of a response in chunks of one byte', async() => {
        const stream = parser.parseJsonResultsStream(Readable.from(chunk(bytes, 1), { objectMode: true }));
        const variables = new Promise(resolve => stream.on('variables', resolve));
        const link = new Promise(resolve => stream.on('link', resolve));
        const metadata = new Promise(resolve => stream.on('metadata', resolve));
        await arrayifyStream(stream);
        await expect(variables).resolves.toEqualRdfTermArray([ DF.variable('a'), DF.variable('b') ]);
        await expect(link).resolves.toEqual([ '"bindings": [' ]);
        await expect(metadata).resolves.toEqual({ results: { bindings: [{ a: {}}]}});
      });

      it('should parse a response with a surrogate pair in the head at the end of a chunk', async() => {
        const link = `😀${'a'.repeat(63)}`;
        const stream = parser.parseJsonResultsStream(Readable.from([
          Buffer.from(`{"head":{"link":["${link}`),
          Buffer.from('"]},"results":{"bindings":[]}}'),
        ], { objectMode: true }));
        const links = new Promise(resolve => stream.on('link', resolve));
        await expect(arrayifyStream(stream)).resolves.toEqual([]);
        await expect(links).resolves.toEqual([ link ]);
      });

      it('should parse a response with the head after the results', async() => {
        const stream = parser.parseJsonResultsStream(streamifyString(
          '{"results":{"bindings":[{"a":{"type":"uri","value":"a"}}]},"head":{"vars":["a"]}}',
        ));
        const variables = new Promise(resolve => stream.on('variables', resolve));
        await expect(arrayifyStream(stream)).resolves.toEqual([{ '?a': DF.namedNode('a') }]);
        await expect(variables).resolves.toEqualRdfTermArray([ DF.variable('a') ]);
      });

      it('should scan the text of a solution over many chunks only once', async() => {
        const guesses = jest.spyOn(<any> SolutionsSplitter, 'guessSolutionsEnd');
        const scans = jest.spyOn(<any> SolutionsSplitter.prototype, 'findSolutionsEnd');
        const value = 'a'.repeat(100_000);
        const text = `{"results":{"bindings":[{"a":{"type":"literal","value":"${value}"}},{"a":{"type":"uri","value":"b"}}]}}`;
        await expect(parseChunks(chunk(Buffer.from(text), 100))).resolves
          .toEqual([{ '?a': DF.literal(value) }, { '?a': DF.namedNode('b') }]);
        const length = (spy: jest.SpyInstance): number => spy.mock.calls
          .reduce((sum, [ part ]) => sum + part.length, 0);
        expect(length(guesses)).toBeLessThanOrEqual(text.length);
        expect(length(scans)).toBeLessThanOrEqual(text.length);
        guesses.mockRestore();
        scans.mockRestore();
      });

      it('should parse a response with an empty solution', async() => {
        await expect(parseChunks([ '{"results":{"bindings":[ {} ', ', {} ]}}' ])).resolves.toEqual([{}, {}]);
      });

      it('should parse a response with a second bindings array', async() => {
        await expect(parseChunks([
          '{"results":{"bindings":[{"a":{"type":"uri","value":"a"}}],"bindings":[{"a":{"type":"uri","value":"b"}}]}}',
        ])).resolves.toEqual([{ '?a': DF.namedNode('a') }, { '?a': DF.namedNode('b') }]);
      });

      it('should parse a response with whitespace in the bindings key that exceeds a chunk', async() => {
        await expect(parseChunks([
          `{"results":{"bindings"${' '.repeat(100)}`,
          ':[{"a":{"type":"uri","value":"a"}}]}}',
        ])).resolves.toEqual([{ '?a': DF.namedNode('a') }]);
      });

      it('should parse solutions with trailing commas, as before', async() => {
        const expected = [{ '?a': DF.namedNode('a') }, { '?a': DF.namedNode('b') }];
        const text = '{"results":{"bindings":[{"a":{"type":"uri","value":"a"}},{"a":{"type":"uri","value":"b"},},]}}';
        const split = text.indexOf('},{') + 2;
        await expect(parseChunks([ text ])).resolves.toEqual(expected);
        await expect(parseChunks([ text.slice(0, split), text.slice(split) ])).resolves.toEqual(expected);
      });

      it('should emit an error on an invalid solution', async() => {
        await expect(parseChunks([ '{"results":{"bindings":[{"a":{"type":"uri","value":"a"}},', '{"a":x}]}}' ])).rejects
          .toThrow('Unexpected "x"');
      });

      it('should emit an error on an invalid solution end', async() => {
        await expect(parseChunks([ '{"results":{"bindings":[{"a":{"type":"uri","value":"a"}}}]}}' ])).rejects
          .toThrow('Unexpected RIGHT_BRACE');
      });

      it('should emit an error on a truncated response', async() => {
        await expect(parseChunks([ bytes.subarray(0, 300) ])).rejects
          .toThrow('No valid SPARQL query results were found.');
      });

      it('should emit the solutions in a truncated response if errors on missing results are suppressed', async() => {
        const lenientParser = new SparqlJsonParser({ prefixVariableQuestionMark: true });
        await expect(parseChunks([ bytes.subarray(0, 300) ], lenientParser)).resolves
          .toEqual(parser.parseJsonResults(JSON.parse(document)).slice(0, 2));
      });

      it('should parse random responses in chunks, and their truncations', async() => {
        let seed = 1;
        const random = (n: number): number => {
          seed = (seed * 1_103_515_245 + 12_345) & 0x7F_FF_FF_FF;
          return (seed >> 8) % n;
        };
        const fragments = [ '}}', '}},', ']}}', '"', '\\', '{', '[', ']', '},{', 'é', '😀', '\uFEFF', ' ', '\n', 'a' ];
        const value = (): string => Array.from({ length: random(8) }, () => fragments[random(fragments.length)])
          .join('');
        const term = (depth: number): any => random(6) === 0 && depth < 2 ?
            {
              type: 'triple',
              value: { subject: term(depth + 1), predicate: term(depth + 1), object: term(depth + 1) },
            } :
            { type: 'literal', value: value() };
        const solution = (): any => Object
          .fromEntries(Array.from({ length: random(4) }, (_, i) => [ `v${i}`, term(0) ]));
        const lenientParser = new SparqlJsonParser({ prefixVariableQuestionMark: true });

        for (let i = 0; i < 300; i++) {
          const text = JSON.stringify({
            head: { vars: [ 'v0' ]},
            results: { bindings: Array.from({ length: random(12) }, solution) },
            ...random(4) === 0 ? { metadata: { bindings: [{ a: {}}]}} : {},
          }, null, random(3));
          const buffer = Buffer.from(text);
          const size = random(4) === 0 ? 1 : 1 + random([ 20, 200, 100_000 ][random(3)]);
          const expected = parser.parseJsonResults(JSON.parse(text));
          await expect(parseChunks(chunk(buffer, size))).resolves.toEqual(expected);

          const truncated = buffer.subarray(0, random(buffer.length));
          const solutions = await parseChunks(chunk(truncated, size), lenientParser);
          expect(solutions).toEqual(expected.slice(0, solutions.length));
        }
      });
    });
  });

  describe('#parseJsonBindings', () => {
    it('should convert bindings with named nodes', () => {
      return expect(parser.parseJsonBindings({
        book: { type: 'uri', value: 'http://example.org/book/book6' },
      })).toEqual({ '?book': DF.namedNode('http://example.org/book/book6') });
    });

    it('should convert bindings with named nodes without variable prefixing', () => {
      return expect(new SparqlJsonParser().parseJsonBindings({
        book: { type: 'uri', value: 'http://example.org/book/book6' },
      })).toEqual({ book: DF.namedNode('http://example.org/book/book6') });
    });

    it('should convert bindings with blank nodes', () => {
      return expect(parser.parseJsonBindings({
        book: { type: 'bnode', value: 'abc' },
      })).toEqual({ '?book': DF.blankNode('abc') });
    });

    it('should convert bindings with literals', () => {
      return expect(parser.parseJsonBindings({
        book: { type: 'literal', value: 'abc' },
      })).toEqual({ '?book': DF.literal('abc') });
    });

    it('should convert bindings with languaged literals', () => {
      return expect(parser.parseJsonBindings({
        book: { type: 'literal', value: 'abc', 'xml:lang': 'en-us' },
      })).toEqual({ '?book': DF.literal('abc', 'en-us') });
    });

    it('should convert bindings with languaged literals with direction', () => {
      return expect(parser.parseJsonBindings({
        book: { type: 'literal', value: 'abc', 'xml:lang': 'en-us', 'its:dir': 'ltr' },
      })).toEqual({ '?book': DF.literal('abc', { language: 'en-us', direction: 'ltr' }) });
    });

    it('should convert bindings with datatyped literals', () => {
      return expect(parser.parseJsonBindings({
        book: { type: 'literal', value: 'abc', datatype: 'http://ex' },
      })).toEqual({ '?book': DF.literal('abc', DF.namedNode('http://ex')) });
    });

    it('should convert bindings with Virtuoso\'s datatyped literals', () => {
      return expect(parser.parseJsonBindings({
        book: { type: 'typed-literal', value: 'abc', datatype: 'http://ex' },
      })).toEqual({ '?book': DF.literal('abc', DF.namedNode('http://ex')) });
    });

    it('should convert bindings with triples', () => {
      return expect(parser.parseJsonBindings({
        book: {
          type: 'triple',
          value: {
            subject: {
              type: 'uri',
              value: 'http://example.org/alice',
            },
            predicate: {
              type: 'uri',
              value: 'http://example.org/name',
            },
            object: {
              type: 'literal',
              value: 'Alice',
              datatype: 'http://example.org/Type',
            },
          },
        },
      })).toEqual({
        '?book': DF.quad(
          DF.namedNode('http://example.org/alice'),
          DF.namedNode('http://example.org/name'),
          DF.literal('Alice', DF.namedNode('http://example.org/Type')),
        ),
      });
    });

    it('should convert bindings with nested triples', () => {
      return expect(parser.parseJsonBindings({
        book: {
          type: 'triple',
          value: {
            subject: {
              type: 'triple',
              value: {
                subject: {
                  type: 'uri',
                  value: 'http://example.org/alice',
                },
                predicate: {
                  type: 'uri',
                  value: 'http://example.org/name',
                },
                object: {
                  type: 'literal',
                  value: 'Alice',
                  datatype: 'http://example.org/Type',
                },
              },
            },
            predicate: {
              type: 'uri',
              value: 'http://example.org/sameAs',
            },
            object: {
              type: 'triple',
              value: {
                subject: {
                  type: 'uri',
                  value: 'http://example.org/alice',
                },
                predicate: {
                  type: 'uri',
                  value: 'http://example.org/name',
                },
                object: {
                  type: 'literal',
                  value: 'Alice',
                  datatype: 'http://example.org/Type',
                },
              },
            },
          },
        },
      })).toEqual({
        '?book': DF.quad(
          DF.quad(
            DF.namedNode('http://example.org/alice'),
            DF.namedNode('http://example.org/name'),
            DF.literal('Alice', DF.namedNode('http://example.org/Type')),
          ),
          DF.namedNode('http://example.org/sameAs'),
          DF.quad(
            DF.namedNode('http://example.org/alice'),
            DF.namedNode('http://example.org/name'),
            DF.literal('Alice', DF.namedNode('http://example.org/Type')),
          ),
        ),
      });
    });

    it('should throw on bindings with invalid triples', () => {
      return expect(() => parser.parseJsonBindings({
        book: {
          type: 'triple',
          value: {
            subject: {
              type: 'uri',
              value: 'http://example.org/alice',
            },
            predicate: {
              type: 'uri',
              value: 'http://example.org/name',
            },
          },
        },
      })).toThrow('Invalid quoted triple');
    });

    it('should convert mixed bindings', () => {
      return expect(parser.parseJsonBindings({
        book1: { type: 'uri', value: 'http://example.org/book/book6' },
        book2: { type: 'bnode', value: 'abc' },
        book3: { type: 'literal', value: 'abc' },
        book4: { type: 'literal', value: 'abc', 'xml:lang': 'en-us' },
        book5: { type: 'literal', value: 'abc', datatype: 'http://ex' },
      })).toEqual({
        '?book1': DF.namedNode('http://example.org/book/book6'),
        '?book2': DF.blankNode('abc'),
        '?book3': DF.literal('abc'),
        '?book4': DF.literal('abc', 'en-us'),
        '?book5': DF.literal('abc', DF.namedNode('http://ex')),
      });
    });
  });

  describe('#parseJsonBoolean', () => {
    it('should convert an empty SPARQL JSON response', () => {
      return expect(() => parser.parseJsonBoolean({})).toThrow();
    });

    it('should throw on an unsupported media type version', () => {
      return expect(() => parser.parseJsonBoolean({}, 'version-unknown'))
        .toThrow('Detected unsupported version as media type parameter: version-unknown');
    });

    it('should convert an true SPARQL JSON boolean response', () => {
      return expect(parser.parseJsonBoolean({ boolean: true })).toBe(true);
    });

    it('should convert an false SPARQL JSON boolean response', () => {
      return expect(parser.parseJsonBoolean({ boolean: false })).toBe(false);
    });
  });

  describe('#parseJsonBooleanStream', () => {
    it('should reject on an empty SPARQL JSON response', async() => {
      return expect(parser.parseJsonBooleanStream(streamifyString(`{}`))).rejects.toBeTruthy();
    });

    it('should convert a true SPARQL JSON boolean response', async() => {
      return await expect(parser.parseJsonBooleanStream(streamifyString(`{ "boolean": true }`))).resolves.toBe(true);
    });

    it('should throw on an unsupported media type version', async() => {
      return await expect(parser.parseJsonBooleanStream(streamifyString(`{ "boolean": true }`), 'version-unknown'))
        .rejects.toThrow('Detected unsupported version as media type parameter: version-unknown');
    });

    it('should convert a false SPARQL JSON boolean response', async() => {
      return await expect(parser.parseJsonBooleanStream(streamifyString(`{ "boolean": false }`))).resolves.toBe(false);
    });

    it('should reject on an invalid JSON', async() => {
      return expect(() => parser.parseJsonBooleanStream(streamifyString(`{`))).rejects.toBeTruthy();
    });

    it('should reject on an erroring stream', async() => {
      const errorStream = new PassThrough();
      errorStream._read = () => errorStream.emit('error', new Error('Some stream error'));
      return expect(parser.parseJsonBooleanStream(errorStream)).rejects.toBeTruthy();
    });
  });
});
