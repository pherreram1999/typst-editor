package httpapi

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestSourceChunk(t *testing.T) {
	text := "uno\ndos\ntres\n"
	cases := []struct {
		off, lim int
		want     string
		wantNext int
	}{
		{0, 100, text, len(text)},
		{0, 6, "uno\n", 4}, // corta en la última línea completa
		{4, 4, "dos\n", 8}, // exacto
		{0, 2, "un", 2},    // una línea que no cabe: corta por bytes
		{len(text), 10, "", len(text)},
	}
	for _, c := range cases {
		got, next := sourceChunk(text, c.off, c.lim)
		if got != c.want || next != c.wantNext {
			t.Errorf("sourceChunk(%d,%d) = %q,%d; quiero %q,%d", c.off, c.lim, got, next, c.want, c.wantNext)
		}
	}
	// Nunca parte un carácter UTF-8.
	acc := "áéí"
	got, next := sourceChunk(acc, 0, 3)
	if got != "á" || next != 2 {
		t.Errorf("UTF-8: %q,%d", got, next)
	}
	got, _ = sourceChunk(acc, 1, 10) // offset a mitad de carácter: retrocede
	if got != acc {
		t.Errorf("offset a mitad de carácter: %q", got)
	}
	got, next = sourceChunk(acc, 0, 1) // límite menor que un carácter: avanza uno entero
	if got != "á" || next != 2 {
		t.Errorf("límite pequeño: %q,%d", got, next)
	}
}

func TestDocumentSource(t *testing.T) {
	s := New(nil, nil, nil, Options{DataDir: t.TempDir()})
	dir := s.projectDir(1)
	write := func(rel, text string) {
		abs := filepath.Join(dir, filepath.FromSlash(rel))
		os.MkdirAll(filepath.Dir(abs), 0o755)
		if err := os.WriteFile(abs, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write("main.typ", "#import \"config/tpl.typ\": *\n= Título\n#include \"cap/a.typ\"\n// #include \"cap/comentado.typ\"\n#include \"cap/b.typ\"\n#include \"falta.typ\"\n")
	write("cap/a.typ", "Capítulo A\n#include \"sub.typ\"")
	write("cap/sub.typ", "Sub de A, con acentos: ñandú\n")
	write("cap/b.typ", "Capítulo B\n#include \"../cap/a.typ\"\n") // repetido: no se vuelve a añadir
	write("cap/comentado.typ", "no\n")
	write("config/tpl.typ", "#let x = 1\n")
	p := &Project{ID: 1, MainFile: "main.typ"}

	for _, numbers := range []bool{false, true} {
		d, err := s.documentSource(p, false, numbers)
		if err != nil {
			t.Fatal(err)
		}
		var paths []string
		for _, f := range d.Files {
			paths = append(paths, f.Path)
		}
		if got := strings.Join(paths, ","); got != "main.typ,cap/a.typ,cap/sub.typ,cap/b.typ" {
			t.Errorf("orden: %s", got)
		}
		if strings.Join(d.Missing, ",") != "falta.typ" {
			t.Errorf("faltantes: %v", d.Missing)
		}
		all := d.String()
		if int64(len(all)) != d.Total {
			t.Errorf("numbers=%v: Total %d, texto %d", numbers, d.Total, len(all))
		}
		for _, f := range d.Files {
			if !strings.HasPrefix(strings.TrimPrefix(all[f.Offset:], "\n"), "// ==== "+f.Path+" ") {
				t.Errorf("offset de %s no apunta a su cabecera", f.Path)
			}
		}
		if numbers && !strings.Contains(all, "     1\tCapítulo A\n     2\t#include") {
			t.Errorf("sin números de línea:\n%s", all)
		}
	}

	d, err := s.documentSource(p, true, false)
	if err != nil {
		t.Fatal(err)
	}
	if n := len(d.Files); n != 6 || d.Files[5].Reached || !strings.Contains(d.String(), "no incluido desde el principal") {
		t.Errorf("all: %d archivos, %+v", n, d.Files)
	}

	if _, err := s.documentSource(&Project{ID: 1, MainFile: "no.typ"}, false, false); err == nil {
		t.Error("principal inexistente: se esperaba error")
	}
}
