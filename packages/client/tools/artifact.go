package tools

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	libraryv1 "github.com/xlsft/harness/packages/client/gen/harness/library/v1"
)

// ArtifactList finds the user's own artifacts by title without retrieving their contents.
type ArtifactList struct{}

func (*ArtifactList) Name() string                  { return "ArtifactList" }
func (*ArtifactList) ReadOnly(json.RawMessage) bool { return true }
func (*ArtifactList) Run(ctx context.Context, env *Env, call Call) Result {
	var in struct {
		Query     string `json:"query"`
		PageToken string `json:"page_token"`
	}
	if err := decode(call.Input, &in); err != nil {
		return ErrorResult("%v", err)
	}
	if env.Library == nil {
		return ErrorResult("Artifacts require a server connection.")
	}
	ctx, cancel := context.WithTimeout(ctx, libraryTimeout)
	defer cancel()
	res, err := env.Library.ListArtifacts(ctx, &libraryv1.ListArtifactsRequest{Filter: libraryv1.ListArtifactsRequest_FILTER_MINE, Query: in.Query, PageToken: in.PageToken, PageSize: 25})
	if err != nil {
		return libraryError(err, "Listing artifacts failed")
	}
	var out strings.Builder
	for _, a := range res.GetArtifacts() {
		fmt.Fprintf(&out, "%s %q (version %d, %s, indexed: %t) %s\n", a.GetId(), a.GetTitle(), a.GetCurrent().GetNumber(), artifactVisibility(a), a.GetIndexable(), a.GetShareUrl())
	}
	if out.Len() == 0 {
		out.WriteString("No matching artifacts.")
	}
	if next := res.GetNextPageToken(); next != "" {
		fmt.Fprintf(&out, "Next page_token: %s", next)
	}
	return TextResult(out.String(), map[string]any{"count": len(res.GetArtifacts()), "nextPageToken": res.GetNextPageToken()})
}

func artifactVisibility(a *libraryv1.Artifact) string {
	return strings.ToLower(strings.TrimPrefix(a.GetVisibility().String(), "ARTIFACT_VISIBILITY_"))
}

// ArtifactSetVisibility changes who may read all versions of an owned artifact.
type ArtifactSetVisibility struct{}

func (*ArtifactSetVisibility) Name() string                  { return "ArtifactSetVisibility" }
func (*ArtifactSetVisibility) ReadOnly(json.RawMessage) bool { return false }
func (*ArtifactSetVisibility) AlwaysAsk() bool               { return true }

type artifactAccess struct {
	ID         string `json:"artifact_id"`
	Visibility string `json:"visibility"`
	Indexable  *bool  `json:"indexable"`
}

func (*ArtifactSetVisibility) PermissionHints(_ context.Context, _ *Env, call Call) PermissionHints {
	var in artifactAccess
	if err := decode(call.Input, &in); err != nil {
		return PermissionHints{}
	}
	audience := map[string]string{"private": "only you", "shared": "all signed-in users of this server", "public": "anyone with the link"}[in.Visibility]
	if audience == "" {
		return PermissionHints{}
	}
	question := fmt.Sprintf("Make all versions of %q available to %s?", in.ID, audience)
	if in.Indexable != nil && *in.Indexable {
		question += " Search engines may index this page."
	}
	return PermissionHints{Sensitive: question}
}

func (*ArtifactSetVisibility) Run(ctx context.Context, env *Env, call Call) Result {
	var in artifactAccess
	if err := decode(call.Input, &in); err != nil {
		return ErrorResult("%v", err)
	}
	if env.Library == nil {
		return ErrorResult("Artifacts require a server connection.")
	}
	if strings.TrimSpace(in.ID) == "" {
		return ErrorResult("InputValidationError: artifact_id is required")
	}
	var visibility libraryv1.ArtifactVisibility
	switch in.Visibility {
	case "private":
		visibility = libraryv1.ArtifactVisibility_ARTIFACT_VISIBILITY_PRIVATE
	case "shared":
		visibility = libraryv1.ArtifactVisibility_ARTIFACT_VISIBILITY_SHARED
	case "public":
		visibility = libraryv1.ArtifactVisibility_ARTIFACT_VISIBILITY_PUBLIC
	default:
		return ErrorResult("InputValidationError: visibility must be private, shared or public")
	}
	if in.Indexable != nil && *in.Indexable && in.Visibility != "public" {
		return ErrorResult("InputValidationError: only public artifacts can be indexed")
	}
	ctx, cancel := context.WithTimeout(ctx, libraryTimeout)
	defer cancel()
	res, err := env.Library.UpdateArtifact(ctx, &libraryv1.UpdateArtifactRequest{Id: in.ID, Visibility: &visibility, Indexable: in.Indexable})
	if err != nil {
		return libraryError(err, "Changing artifact visibility failed")
	}
	a := res.GetArtifact()
	if a.GetId() != in.ID || a.GetVisibility() != visibility {
		return ErrorResult("The server did not confirm the requested visibility.")
	}
	return TextResult(fmt.Sprintf("Artifact %q (%s) is %s. Indexed: %t. %s", a.GetTitle(), a.GetId(), artifactVisibility(a), a.GetIndexable(), a.GetShareUrl()), map[string]any{"artifactId": a.GetId(), "visibility": artifactVisibility(a), "indexable": a.GetIndexable(), "shareUrl": a.GetShareUrl()})
}
