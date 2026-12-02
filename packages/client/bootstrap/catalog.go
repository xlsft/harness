package bootstrap

import "github.com/xlsft/harness/packages/client/llm"

// CatalogSnapshot returns the currently published model catalog. Catalogs are immutable after publication.
func (s *Session) CatalogSnapshot() *llm.Catalog {
	s.catalogMu.RLock()
	defer s.catalogMu.RUnlock()
	return s.Catalog
}

// SetCatalog publishes a fresh catalog to this session and to future subagents.
func (s *Session) SetCatalog(catalog *llm.Catalog) {
	s.catalogMu.Lock()
	s.Catalog = catalog
	s.catalogMu.Unlock()
	if s.Subagents != nil {
		s.Subagents.SetCatalog(catalog)
	}
}
