import { PassThrough } from 'node:stream';
import { arrayifyStream } from 'arrayify-stream';
import 'jest-rdf';
import { DataFactory } from 'rdf-data-factory';
import streamifyString = require('streamify-string');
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

    it('should accept lang on literals from Virtuoso', () => {
      return expect(parser.parseJsonBindings({
        book: { type: 'literal', value: 'abc', lang: 'en' },
      })).toEqual({ '?book': DF.literal('abc', 'en') });
    });

    it('should prefer xml:lang over lang when both are present', () => {
      return expect(parser.parseJsonBindings({
        book: { type: 'literal', value: 'abc', 'xml:lang': 'en', lang: 'fr' },
      })).toEqual({ '?book': DF.literal('abc', 'en') });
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
