package httpapi

import (
	"fmt"
	"io"
	"net/http"
	"path"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"typsteditor/backend/internal/typst"
)

// Texto fuente del documento completo: el archivo principal y, en
// profundidad, cada #include literal en el orden en que aparece (el mismo
// recorrido que la sincronización de la vista previa), unidos en un solo
// texto con una cabecera por archivo. Pensado para que un agente lea el
// documento sin ir archivo por archivo. Usa el texto vivo del editor.

const (
	sourceDefaultLimit = 1 << 20 // trozo por defecto de la API (bytes)
	sourceMaxLimit     = 8 << 20
)

// docFile describe un archivo dentro del texto unido.
type docFile struct {
	Path    string `json:"path"`
	Offset  int64  `json:"offset"` // byte de su cabecera en el texto unido
	Bytes   int64  `json:"bytes"`  // bytes que ocupa (cabecera incluida)
	Lines   int    `json:"lines"`
	Reached bool   `json:"reached"` // false: no se alcanza desde el principal (solo con all)
}

// docSource es el documento listo para escribirse.
type docSource struct {
	MainFile string    `json:"main_file"`
	Files    []docFile `json:"files"`
	Missing  []string  `json:"missing"` // #include que no se pudieron leer
	Total    int64     `json:"total_bytes"`
	texts    []string
	numbers  bool
}

// documentSource reúne los archivos del documento. Con all, añade al final
// los .typ que no se alcanzan por #include (plantillas importadas, includes
// calculados). Con numbers, cada línea lleva su número dentro de su archivo.
func (s *Server) documentSource(p *Project, all, numbers bool) (*docSource, error) {
	d := &docSource{MainFile: p.MainFile, Files: []docFile{}, Missing: []string{}, numbers: numbers}
	seen := map[string]bool{}
	var visit func(rel string, root bool) error
	visit = func(rel string, root bool) error {
		if seen[rel] {
			return nil
		}
		seen[rel] = true
		text, err := s.readText(p, rel)
		if err != nil {
			if root {
				return errf(http.StatusNotFound, "no se pudo leer el archivo principal "+rel)
			}
			d.Missing = append(d.Missing, rel)
			return nil
		}
		d.add(rel, text, true)
		for _, inc := range typst.Includes(rel, text) {
			if _, err := cleanPath(inc); err != nil {
				d.Missing = append(d.Missing, inc)
				continue
			}
			if err := visit(inc, false); err != nil {
				return err
			}
		}
		return nil
	}
	if err := visit(p.MainFile, true); err != nil {
		return nil, err
	}
	if all {
		files, err := s.projectFiles(p.ID)
		if err != nil {
			return nil, errf(http.StatusInternalServerError, "no se pudo leer el proyecto")
		}
		for _, f := range files {
			if seen[f.Path] || !strings.EqualFold(path.Ext(f.Path), ".typ") {
				continue
			}
			seen[f.Path] = true
			if text, err := s.readText(p, f.Path); err == nil {
				d.add(f.Path, text, false)
			}
		}
	}
	return d, nil
}

func (d *docSource) add(rel, text string, reached bool) {
	text = strings.TrimSuffix(text, "\n")
	lines := strings.Count(text, "\n") + 1
	n := int64(len(fileHeader(rel, lines, reached, len(d.Files) > 0)) + d.bodyLen(text, lines))
	d.Files = append(d.Files, docFile{Path: rel, Offset: d.Total, Bytes: n, Lines: lines, Reached: reached})
	d.texts = append(d.texts, text)
	d.Total += n
}

// fileHeader separa los archivos; empieza por «//» para que siga siendo
// un comentario de Typst.
func fileHeader(rel string, lines int, reached, sep bool) string {
	h := fmt.Sprintf("// ==== %s (%d líneas) ====\n", rel, lines)
	if !reached {
		h = fmt.Sprintf("// ==== %s (%d líneas; no incluido desde el principal) ====\n", rel, lines)
	}
	if sep {
		h = "\n" + h
	}
	return h
}

func (d *docSource) bodyLen(text string, lines int) int {
	n := len(text) + 1
	if d.numbers {
		for i := 1; i <= lines; i++ {
			n += max(6, len(strconv.Itoa(i))) + 1 // «%6d\t», como read_file
		}
	}
	return n
}

// writeTo escribe el texto unido; flush (si no es nil) se llama tras cada archivo.
func (d *docSource) writeTo(w io.Writer, flush func()) error {
	for i, f := range d.Files {
		if _, err := io.WriteString(w, fileHeader(f.Path, f.Lines, f.Reached, i > 0)); err != nil {
			return err
		}
		if d.numbers {
			var b strings.Builder
			for j, l := range strings.Split(d.texts[i], "\n") {
				fmt.Fprintf(&b, "%6d\t%s\n", j+1, l)
			}
			if _, err := io.WriteString(w, b.String()); err != nil {
				return err
			}
		} else if _, err := io.WriteString(w, d.texts[i]+"\n"); err != nil {
			return err
		}
		if flush != nil {
			flush()
		}
	}
	return nil
}

func (d *docSource) String() string {
	var b strings.Builder
	b.Grow(int(d.Total))
	d.writeTo(&b, nil)
	return b.String()
}

// sourceChunk devuelve el trozo de text que empieza en offset con como mucho
// limit bytes, cortado al final de una línea (o, si una sola línea no cabe,
// en el límite de un carácter). next == len(text) cuando no queda nada.
func sourceChunk(text string, offset, limit int) (chunk string, next int) {
	offset = min(max(offset, 0), len(text))
	for offset > 0 && offset < len(text) && !utf8.RuneStart(text[offset]) {
		offset--
	}
	end := offset + max(limit, 1)
	if end >= len(text) {
		return text[offset:], len(text)
	}
	if i := strings.LastIndexByte(text[offset:end], '\n'); i >= 0 {
		end = offset + i + 1
	} else {
		for end > offset && !utf8.RuneStart(text[end]) {
			end--
		}
		if end == offset { // límite menor que un carácter
			_, n := utf8.DecodeRuneInString(text[offset:])
			end = offset + n
		}
	}
	return text[offset:end], end
}

// projectSource: GET /api/projects/{id}/source
//
//	?offset=&limit=   trozo en bytes (por defecto 1 MiB, máx. 8 MiB) → JSON
//	?stream=1         todo el texto como text/plain, archivo a archivo
//	?all=1            añade los .typ no incluidos desde el principal
//	?line_numbers=1   numera las líneas de cada archivo
func (s *Server) projectSource(w http.ResponseWriter, r *http.Request) {
	p, ok := s.loadProject(w, r)
	if !ok {
		return
	}
	q := r.URL.Query()
	d, err := s.documentSource(p, boolParam(q.Get("all")), boolParam(q.Get("line_numbers")))
	if err != nil {
		writeAPIError(w, err)
		return
	}
	if boolParam(q.Get("stream")) || strings.Contains(r.Header.Get("Accept"), "text/plain") && q.Get("offset") == "" {
		longRequest(w, 10*time.Minute)
		h := w.Header()
		h.Set("Content-Type", "text/plain; charset=utf-8")
		h.Set("Content-Length", strconv.FormatInt(d.Total, 10))
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Document-Files", strconv.Itoa(len(d.Files)))
		if boolParam(q.Get("download")) {
			h.Set("Content-Disposition", attachment(strings.TrimSuffix(path.Base(p.MainFile), ".typ")+".fuente.typ"))
		}
		rc := http.NewResponseController(w)
		d.writeTo(w, func() { rc.Flush() })
		return
	}
	offset, err1 := intParam(q.Get("offset"), 0)
	limit, err2 := intParam(q.Get("limit"), sourceDefaultLimit)
	if err1 != nil || err2 != nil || offset < 0 || int64(offset) > d.Total || limit <= 0 {
		writeError(w, http.StatusBadRequest, "offset o limit inválidos")
		return
	}
	text, next := sourceChunk(d.String(), offset, min(limit, sourceMaxLimit))
	writeJSON(w, http.StatusOK, map[string]any{
		"main_file":   d.MainFile,
		"files":       d.Files,
		"missing":     d.Missing,
		"total_bytes": d.Total,
		"offset":      offset,
		"next_offset": next,
		"truncated":   int64(next) < d.Total,
		"text":        text,
	})
}

func boolParam(v string) bool {
	switch strings.ToLower(v) {
	case "1", "true", "si", "sí", "yes":
		return true
	}
	return false
}

func intParam(v string, def int) (int, error) {
	if v == "" {
		return def, nil
	}
	return strconv.Atoi(v)
}
