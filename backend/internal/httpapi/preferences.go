package httpapi

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"time"
)

// Preferencias de cada usuario (por cuenta, no por navegador): se guardan como
// un objeto JSON en user_preferences.data. Un PUT envía solo las claves que
// cambian; las demás se conservan. Los invitados no tienen preferencias en el
// servidor (requireAuth les responde 403) y las guardan en su navegador.

// Tamaño de la letra del editor, en píxeles.
const (
	minEditorFontSize     = 8
	maxEditorFontSize     = 28
	defaultEditorFontSize = 14
)

type Preferences struct {
	EditorFontSize int `json:"editor_font_size"`
}

func defaultPreferences() Preferences {
	return Preferences{EditorFontSize: defaultEditorFontSize}
}

// loadPreferences devuelve las preferencias guardadas sobre los valores por
// defecto (una clave que falta o un valor fuera de rango vuelve al defecto).
func (s *Server) loadPreferences(r *http.Request, userID int64) (Preferences, error) {
	p := defaultPreferences()
	var data string
	err := s.db.QueryRowContext(r.Context(), `SELECT data FROM user_preferences WHERE user_id = ?`, userID).Scan(&data)
	if errors.Is(err, sql.ErrNoRows) {
		return p, nil
	}
	if err != nil {
		return p, err
	}
	_ = json.Unmarshal([]byte(data), &p) // un JSON dañado deja los valores por defecto
	if p.EditorFontSize < minEditorFontSize || p.EditorFontSize > maxEditorFontSize {
		p.EditorFontSize = defaultEditorFontSize
	}
	return p, nil
}

func (s *Server) getPreferences(w http.ResponseWriter, r *http.Request) {
	p, err := s.loadPreferences(r, currentUser(r).ID)
	if err != nil {
		internalError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, p)
}

func (s *Server) updatePreferences(w http.ResponseWriter, r *http.Request) {
	var in struct {
		EditorFontSize *int `json:"editor_font_size"`
	}
	if err := decode(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	u := currentUser(r)
	p, err := s.loadPreferences(r, u.ID)
	if err != nil {
		internalError(w, err)
		return
	}
	if in.EditorFontSize != nil {
		if *in.EditorFontSize < minEditorFontSize || *in.EditorFontSize > maxEditorFontSize {
			writeError(w, http.StatusBadRequest, "el tamaño de letra debe estar entre 8 y 28")
			return
		}
		p.EditorFontSize = *in.EditorFontSize
	}
	data, _ := json.Marshal(p)
	d, now := s.dialect, time.Now()
	if _, err := s.db.ExecContext(r.Context(), `INSERT INTO user_preferences (user_id, data, updated_at) VALUES (?, ?, ?)
`+d.OnConflict("user_id")+`
  data = `+d.Excluded("data")+`,
  updated_at = `+d.Excluded("updated_at"), u.ID, string(data), now); err != nil {
		internalError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, p)
}
