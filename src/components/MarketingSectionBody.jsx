import React from 'react';
import { Link } from 'react-router-dom';

// A section stays one paragraph, unless `text` is an array of steps: then it
// renders as a numbered list. An optional follow-on sentence can link to a
// related marketing page without rewriting the paragraph the crawler test
// matches verbatim. Existing pages keep passing a string, so their markup
// is unchanged.
export default function MarketingSectionBody({ text, link }) {
  return <>
    {Array.isArray(text)
      ? <ol className="cm-section-steps">{text.map(item => <li key={item}>{item}</li>)}</ol>
      : <p>{text}</p>}
    {link ? <p className="cm-context-follow">{link.before}{' '}<Link className="cm-context-link" to={link.to}>{link.label}</Link></p> : null}
  </>;
}
