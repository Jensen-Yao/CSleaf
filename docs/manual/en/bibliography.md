# 📚 Bibliography

> Add references by DOI, manage .bib, cite

[← Contents](../index.md)

### Add a reference in one step

1. Open the **Bibliography** panel in the sidebar.
2. Paste a DOI, arXiv link or ID and press Enter, e.g. `10.1038/nature12373` or `https://arxiv.org/abs/1706.03762`.
3. CSleaf fetches the BibTeX entry online and appends it to the project .bib file; duplicates are skipped.

### Citing

Click an entry in the panel to copy `\cite{key}`; typing `\cite{` in the editor lists all entries.

### Hook the bibliography into your paper

In the preamble (before \begin{document}):

```latex
\usepackage[numbers,sort&compress]{natbib}   % optional: author-year style

% Place before \end{document}:
\bibliographystyle{plainnat}              % or IEEEtran, elsarticle-num, …
\bibliography{references}                % file name without .bib
```

With `latexmk`, BibTeX (or biber for biblatex documents) runs automatically when it is needed. If a citation shows as `[?]`, the key is probably missing from the .bib file — the rule checker underlines that `\cite{}` for you.

> **Note**  
> If the project has no .bib file yet, the first DOI you paste creates `references.bib`.

---

← [Everyday writing](write-basic.md) · [Templates: use, preview, make your own](templates.md) →
