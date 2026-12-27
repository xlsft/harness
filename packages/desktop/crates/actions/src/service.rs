//! Window-bound operations. Each invocation owns a single bounded reply channel.

use crate::Command;
use async_channel::{Receiver, Sender};
use harness_locales::tt;
use harness_wire::harness::{agent, auth, library, llm, mcp, speech, sync, vcs};
use std::time::Instant;

/// A handle to the window worker. No service endpoint or token enters a feature.
#[derive(Clone)]
pub struct Service {
    commands: Sender<Command>,
}

impl Service {
    /// Bind feature operations to the same connection as the session commands.
    pub fn new(commands: Sender<Command>) -> Self {
        Self { commands }
    }

    /// Fetch preferences, or apply a partial update and return the server's snapshot.
    pub async fn preferences(
        &self,
        patch: Option<agent::v1::UpdateUserPreferencesRequest>,
    ) -> Result<agent::v1::UserPreferences, String> {
        match patch {
            Some(request) => self.update_user_preferences(request).await?.preferences,
            None => {
                self.get_user_preferences(Default::default())
                    .await?
                    .preferences
            }
        }
        .ok_or_else(|| tt("settings.preferences.loadError").into())
    }

    /// Queue one call on the window worker. Dropping the receiver cancels its work.
    pub(crate) async fn submit<I, O>(
        &self,
        request: I,
        capacity: usize,
        command: impl FnOnce(Box<Call<I, O>>) -> Command,
    ) -> Result<Receiver<Result<O, String>>, String> {
        let (reply, receiver) = async_channel::bounded(capacity);
        let call = Box::new(Call {
            request,
            reply,
            submitted: Instant::now(),
        });
        self.commands
            .send(command(call))
            .await
            .map_err(|_| tt("connection.error.closed"))?;
        Ok(receiver)
    }

    /// Resolve an operation with one response, including a socket attachment.
    pub(crate) async fn request<I, O>(
        &self,
        request: I,
        command: impl FnOnce(Box<Call<I, O>>) -> Command,
    ) -> Result<O, String> {
        self.submit(request, 1, command)
            .await?
            .recv()
            .await
            .map_err(|_| tt("connection.error.closed"))?
    }
}

/// The caller owns the receiver. Closing it cancels the operation in the worker.
pub struct Call<I, O> {
    /// Generated input, transferred intact to the connected service.
    pub request: I,
    /// Reply for this invocation alone, including translated errors.
    pub reply: Sender<Result<O, String>>,
    /// Time queued, used to reject commands left behind by another connection.
    pub submitted: Instant,
}

/// Explicit list of unary operations available to native feature modules.
/// Each consumer supplies a macro that builds its side of the typed channel.
#[macro_export]
macro_rules! feature_queries {
    ($define:ident) => {
        $define! {
            agent::agent_service {
                set_keep_awake SET_KEEP_AWAKE SetKeepAwake SetKeepAwakeRequest SetKeepAwakeResponse;
                set_output_style SET_OUTPUT_STYLE SetOutputStyle SetOutputStyleRequest SetOutputStyleResponse;
                scan_claude_import SCAN_CLAUDE_IMPORT ScanClaudeImport ScanClaudeImportRequest ScanClaudeImportResponse;
                scan_project_import SCAN_PROJECT_IMPORT ScanProjectImport ScanProjectImportRequest ScanProjectImportResponse;
                run_project_import RUN_PROJECT_IMPORT RunProjectImport RunProjectImportRequest RunProjectImportResponse;
                dismiss_project_import DISMISS_PROJECT_IMPORT DismissProjectImport DismissProjectImportRequest DismissProjectImportResponse;
                list_import_sources LIST_IMPORT_SOURCES ListImportSources ListImportSourcesRequest ListImportSourcesResponse;
                scan_import_source SCAN_IMPORT_SOURCE ScanImportSource ScanImportSourceRequest ScanImportSourceResponse;
                get_computer_use_status GET_COMPUTER_USE_STATUS GetComputerUseStatus GetComputerUseStatusRequest GetComputerUseStatusResponse;
                set_computer_use_enabled SET_COMPUTER_USE_ENABLED SetComputerUseEnabled SetComputerUseEnabledRequest SetComputerUseEnabledResponse;
                set_computer_use_profile SET_COMPUTER_USE_PROFILE SetComputerUseProfile SetComputerUseProfileRequest SetComputerUseProfileResponse;
                request_computer_use_permission REQUEST_COMPUTER_USE_PERMISSION RequestComputerUsePermission RequestComputerUsePermissionRequest RequestComputerUsePermissionResponse;
                list_computer_use_apps LIST_COMPUTER_USE_APPS ListComputerUseApps ListComputerUseAppsRequest ListComputerUseAppsResponse;
                stop_computer_use STOP_COMPUTER_USE StopComputerUse StopComputerUseRequest StopComputerUseResponse;
                keep_attempt KEEP_ATTEMPT KeepAttempt KeepAttemptRequest KeepAttemptResponse;
                discard_attempts DISCARD_ATTEMPTS DiscardAttempts DiscardAttemptsRequest DiscardAttemptsResponse;
                run_shell_command RUN_SHELL_COMMAND RunShellCommand RunShellCommandRequest RunShellCommandResponse;
                stop_shell_command STOP_SHELL_COMMAND StopShellCommand StopShellCommandRequest StopShellCommandResponse;
                get_chat_gpt_subscription GET_CHAT_GPT_SUBSCRIPTION GetChatGptSubscription GetChatGptSubscriptionRequest GetChatGptSubscriptionResponse;
                disconnect_chat_gpt DISCONNECT_CHAT_GPT DisconnectChatGpt DisconnectChatGptRequest DisconnectChatGptResponse;
                disconnect_subscription DISCONNECT_SUBSCRIPTION DisconnectSubscription DisconnectSubscriptionRequest DisconnectSubscriptionResponse;
                uninstall_acp_agent UNINSTALL_ACP_AGENT UninstallAcpAgent UninstallAcpAgentRequest UninstallAcpAgentResponse;
                authenticate_acp_agent AUTHENTICATE_ACP_AGENT AuthenticateAcpAgent AuthenticateAcpAgentRequest AuthenticateAcpAgentResponse;
                create_project_run CREATE_PROJECT_RUN CreateProjectRun CreateProjectRunRequest CreateProjectRunResponse;
                delete_project_run DELETE_PROJECT_RUN DeleteProjectRun DeleteProjectRunRequest DeleteProjectRunResponse;
                send_user_message SEND_USER_MESSAGE SendUserMessage SendUserMessageRequest SendUserMessageResponse;
                list_simulators LIST_SIMULATORS ListSimulators ListSimulatorsRequest ListSimulatorsResponse;
                boot_simulator BOOT_SIMULATOR BootSimulator BootSimulatorRequest BootSimulatorResponse;
                shutdown_simulator SHUTDOWN_SIMULATOR ShutdownSimulator ShutdownSimulatorRequest ShutdownSimulatorResponse;
                simulator_input SIMULATOR_INPUT SimulatorInput SimulatorInputRequest SimulatorInputResponse;
                create_mcp_server CREATE_MCP_SERVER CreateMcpServer CreateMcpServerRequest CreateMcpServerResponse;
                update_speech_settings UPDATE_SPEECH_SETTINGS UpdateSpeechSettings UpdateSpeechSettingsRequest UpdateSpeechSettingsResponse;
                list_speech_voices LIST_SPEECH_VOICES ListSpeechVoices ListSpeechVoicesRequest ListSpeechVoicesResponse;
                list_local_speech_models LIST_LOCAL_SPEECH_MODELS ListLocalSpeechModels ListLocalSpeechModelsRequest ListLocalSpeechModelsResponse;
                delete_speech_model DELETE_SPEECH_MODEL DeleteSpeechModel DeleteSpeechModelRequest DeleteSpeechModelResponse;
                get_speech_settings GET_SPEECH_SETTINGS GetSpeechSettings GetSpeechSettingsRequest GetSpeechSettingsResponse;
                transcribe_audio TRANSCRIBE_AUDIO TranscribeAudio TranscribeAudioRequest TranscribeAudioResponse;
                list_speech_providers LIST_SPEECH_PROVIDERS ListSpeechProviders ListSpeechProvidersRequest ListSpeechProvidersResponse;
                initialize INITIALIZE Initialize InitializeRequest InitializeResponse;
                list_sessions LIST_SESSIONS ListSessions ListSessionsRequest ListSessionsResponse;
                list_recent_folders LIST_RECENT_FOLDERS ListRecentFolders ListRecentFoldersRequest ListRecentFoldersResponse;
                list_directory LIST_DIRECTORY ListDirectory ListDirectoryRequest ListDirectoryResponse;
                list_branches LIST_BRANCHES ListBranches ListBranchesRequest ListBranchesResponse;
                list_output_styles LIST_OUTPUT_STYLES ListOutputStyles ListOutputStylesRequest ListOutputStylesResponse;
                suggest_files SUGGEST_FILES SuggestFiles SuggestFilesRequest SuggestFilesResponse;
                suggest_next_prompt SUGGEST_NEXT_PROMPT SuggestNextPrompt SuggestNextPromptRequest SuggestNextPromptResponse;
                list_checkpoints LIST_CHECKPOINTS ListCheckpoints ListCheckpointsRequest ListCheckpointsResponse;
                rewind REWIND Rewind RewindRequest RewindResponse;
                compact COMPACT Compact CompactRequest CompactResponse;
                get_context_usage GET_CONTEXT_USAGE GetContextUsage GetContextUsageRequest GetContextUsageResponse;
                get_user_preferences GET_USER_PREFERENCES GetUserPreferences GetUserPreferencesRequest GetUserPreferencesResponse;
                update_user_preferences UPDATE_USER_PREFERENCES UpdateUserPreferences UpdateUserPreferencesRequest UpdateUserPreferencesResponse;
                get_sandbox_status GET_SANDBOX_STATUS GetSandboxStatus GetSandboxStatusRequest GetSandboxStatusResponse;
                list_hooks LIST_HOOKS ListHooks ListHooksRequest ListHooksResponse;
                set_hooks_trust SET_HOOKS_TRUST SetHooksTrust SetHooksTrustRequest SetHooksTrustResponse;
                get_workspace_trust GET_WORKSPACE_TRUST GetWorkspaceTrust GetWorkspaceTrustRequest GetWorkspaceTrustResponse;
                set_workspace_trust SET_WORKSPACE_TRUST SetWorkspaceTrust SetWorkspaceTrustRequest SetWorkspaceTrustResponse;
                list_tasks LIST_TASKS ListTasks ListTasksRequest ListTasksResponse;
                stop_task STOP_TASK StopTask StopTaskRequest StopTaskResponse;
                stop_subagent STOP_SUBAGENT StopSubagent StopSubagentRequest StopSubagentResponse;
                get_subagent_transcript GET_SUBAGENT_TRANSCRIPT GetSubagentTranscript GetSubagentTranscriptRequest GetSubagentTranscriptResponse;
                stop_workflow STOP_WORKFLOW StopWorkflow StopWorkflowRequest StopWorkflowResponse;
                list_terminals LIST_TERMINALS ListTerminals ListTerminalsRequest ListTerminalsResponse;
                create_terminal CREATE_TERMINAL CreateTerminal CreateTerminalRequest CreateTerminalResponse;
                attach_terminal ATTACH_TERMINAL AttachTerminal AttachTerminalRequest AttachTerminalResponse;
                kill_terminal KILL_TERMINAL KillTerminal KillTerminalRequest KillTerminalResponse;
                resize_terminal RESIZE_TERMINAL ResizeTerminal ResizeTerminalRequest ResizeTerminalResponse;
                get_environment GET_ENVIRONMENT GetEnvironment GetEnvironmentRequest GetEnvironmentResponse;
                get_folder_info GET_FOLDER_INFO GetFolderInfo GetFolderInfoRequest GetFolderInfoResponse;
                list_file_roots LIST_FILE_ROOTS ListFileRoots ListFileRootsRequest ListFileRootsResponse;
                list_files LIST_FILES ListFiles ListFilesRequest ListFilesResponse;
                read_file READ_FILE ReadFile ReadFileRequest ReadFileResponse;
                get_git_status GET_GIT_STATUS GetGitStatus GetGitStatusRequest GetGitStatusResponse;
                list_side_chats LIST_SIDE_CHATS ListSideChats ListSideChatsRequest ListSideChatsResponse;
                create_side_chat CREATE_SIDE_CHAT CreateSideChat CreateSideChatRequest CreateSideChatResponse;
                get_side_chat GET_SIDE_CHAT GetSideChat GetSideChatRequest GetSideChatResponse;
                update_side_chat UPDATE_SIDE_CHAT UpdateSideChat UpdateSideChatRequest UpdateSideChatResponse;
                delete_side_chat DELETE_SIDE_CHAT DeleteSideChat DeleteSideChatRequest DeleteSideChatResponse;
                stop_side_chat STOP_SIDE_CHAT StopSideChat StopSideChatRequest StopSideChatResponse;
                list_local_providers LIST_LOCAL_PROVIDERS ListLocalProviders ListLocalProvidersRequest ListLocalProvidersResponse;
                add_local_provider ADD_LOCAL_PROVIDER AddLocalProvider AddLocalProviderRequest AddLocalProviderResponse;
                update_local_provider UPDATE_LOCAL_PROVIDER UpdateLocalProvider UpdateLocalProviderRequest UpdateLocalProviderResponse;
                remove_local_provider REMOVE_LOCAL_PROVIDER RemoveLocalProvider RemoveLocalProviderRequest RemoveLocalProviderResponse;
                delete_ollama_model DELETE_OLLAMA_MODEL DeleteOllamaModel DeleteOllamaModelRequest DeleteOllamaModelResponse;
                get_provider_limits GET_PROVIDER_LIMITS GetProviderLimits GetProviderLimitsRequest GetProviderLimitsResponse;
                list_acp_agents LIST_ACP_AGENTS ListAcpAgents ListAcpAgentsRequest ListAcpAgentsResponse;
                get_browser_availability GET_BROWSER_AVAILABILITY GetBrowserAvailability GetBrowserAvailabilityRequest GetBrowserAvailabilityResponse;
                open_browser OPEN_BROWSER OpenBrowser OpenBrowserRequest OpenBrowserResponse;
                list_browser_tabs LIST_BROWSER_TABS ListBrowserTabs ListBrowserTabsRequest ListBrowserTabsResponse;
                close_browser CLOSE_BROWSER CloseBrowser CloseBrowserRequest CloseBrowserResponse;
                clear_browser_data CLEAR_BROWSER_DATA ClearBrowserData ClearBrowserDataRequest ClearBrowserDataResponse;
                get_session_diff GET_SESSION_DIFF GetSessionDiff GetSessionDiffRequest GetSessionDiffResponse;
                get_vcs_status GET_VCS_STATUS GetVcsStatus GetVcsStatusRequest GetVcsStatusResponse;
                list_preview_servers LIST_PREVIEW_SERVERS ListPreviewServers ListPreviewServersRequest ListPreviewServersResponse;
                stop_preview_server STOP_PREVIEW_SERVER StopPreviewServer StopPreviewServerRequest StopPreviewServerResponse;
                get_preview_logs GET_PREVIEW_LOGS GetPreviewLogs GetPreviewLogsRequest GetPreviewLogsResponse;
                get_device_settings GET_DEVICE_SETTINGS GetDeviceSettings GetDeviceSettingsRequest GetDeviceSettingsResponse;
                update_device_settings UPDATE_DEVICE_SETTINGS UpdateDeviceSettings UpdateDeviceSettingsRequest UpdateDeviceSettingsResponse;
                list_diff_bases LIST_DIFF_BASES ListDiffBases ListDiffBasesRequest ListDiffBasesResponse;
                get_session_file_diff GET_SESSION_FILE_DIFF GetSessionFileDiff GetSessionFileDiffRequest GetSessionFileDiffResponse;
                list_mcp_servers LIST_MCP_SERVERS ListMcpServers ListMcpServersRequest ListMcpServersResponse;
                inspect_mcp_server INSPECT_MCP_SERVER InspectMcpServer InspectMcpServerRequest InspectMcpServerResponse;
                update_mcp_server UPDATE_MCP_SERVER UpdateMcpServer UpdateMcpServerRequest UpdateMcpServerResponse;
                delete_mcp_server DELETE_MCP_SERVER DeleteMcpServer DeleteMcpServerRequest DeleteMcpServerResponse;
                set_mcp_server_approval SET_MCP_SERVER_APPROVAL SetMcpServerApproval SetMcpServerApprovalRequest SetMcpServerApprovalResponse;
                set_mcp_tool_rule SET_MCP_TOOL_RULE SetMcpToolRule SetMcpToolRuleRequest SetMcpToolRuleResponse;
                list_mcp_commands LIST_MCP_COMMANDS ListMcpCommands ListMcpCommandsRequest ListMcpCommandsResponse;
                list_mcp_resources LIST_MCP_RESOURCES ListMcpResources ListMcpResourcesRequest ListMcpResourcesResponse;
                list_slash_commands LIST_SLASH_COMMANDS ListSlashCommands ListSlashCommandsRequest ListSlashCommandsResponse;
                list_session_tools LIST_SESSION_TOOLS ListSessionTools ListSessionToolsRequest ListSessionToolsResponse;
                run_doctor RUN_DOCTOR RunDoctor RunDoctorRequest RunDoctorResponse;
                get_diagnostics GET_DIAGNOSTICS GetDiagnostics GetDiagnosticsRequest GetDiagnosticsResponse;
                list_schedules LIST_SCHEDULES ListSchedules ListSchedulesRequest ListSchedulesResponse;
                create_schedule CREATE_SCHEDULE CreateSchedule CreateScheduleRequest CreateScheduleResponse;
                update_schedule UPDATE_SCHEDULE UpdateSchedule UpdateScheduleRequest UpdateScheduleResponse;
                delete_schedule DELETE_SCHEDULE DeleteSchedule DeleteScheduleRequest DeleteScheduleResponse;
                set_schedule_paused SET_SCHEDULE_PAUSED SetSchedulePaused SetSchedulePausedRequest SetSchedulePausedResponse;
                run_schedule_now RUN_SCHEDULE_NOW RunScheduleNow RunScheduleNowRequest RunScheduleNowResponse;
                list_schedule_runs LIST_SCHEDULE_RUNS ListScheduleRuns ListScheduleRunsRequest ListScheduleRunsResponse;
                trust_schedule TRUST_SCHEDULE TrustSchedule TrustScheduleRequest TrustScheduleResponse;
                rotate_schedule_webhook ROTATE_SCHEDULE_WEBHOOK RotateScheduleWebhook RotateScheduleWebhookRequest RotateScheduleWebhookResponse;
                list_inbox LIST_INBOX ListInbox ListInboxRequest ListInboxResponse;
                mark_inbox_read MARK_INBOX_READ MarkInboxRead MarkInboxReadRequest MarkInboxReadResponse;
                interrupt INTERRUPT Interrupt InterruptRequest InterruptResponse;
                respond_to_permission RESPOND_TO_PERMISSION RespondToPermission RespondToPermissionRequest RespondToPermissionResponse;
                answer_question ANSWER_QUESTION AnswerQuestion AnswerQuestionRequest AnswerQuestionResponse;
                respond_to_plan RESPOND_TO_PLAN RespondToPlan RespondToPlanRequest RespondToPlanResponse;
                control_project_run CONTROL_PROJECT_RUN ControlProjectRun ControlProjectRunRequest ControlProjectRunResponse;
                list_project_runs LIST_PROJECT_RUNS ListProjectRuns ListProjectRunsRequest ListProjectRunsResponse;
                get_project_run GET_PROJECT_RUN GetProjectRun GetProjectRunRequest GetProjectRunResponse;
                list_subscriptions LIST_SUBSCRIPTIONS ListSubscriptions ListSubscriptionsRequest ListSubscriptionsResponse;
            }
            agent::extensions_service {
                create_skill CREATE_SKILL CreateSkill CreateSkillRequest CreateSkillResponse;
                remove_skill REMOVE_SKILL RemoveSkill RemoveSkillRequest RemoveSkillResponse;
                set_external_skill_approval SET_EXTERNAL_SKILL_APPROVAL SetExternalSkillApproval SetExternalSkillApprovalRequest SetExternalSkillApprovalResponse;
                remove_external_skill REMOVE_EXTERNAL_SKILL RemoveExternalSkill RemoveExternalSkillRequest RemoveExternalSkillResponse;
                install_external_skill INSTALL_EXTERNAL_SKILL InstallExternalSkill InstallExternalSkillRequest InstallExternalSkillResponse;
                list_extension_skills LIST_EXTENSION_SKILLS ListExtensionSkills ListExtensionSkillsRequest ListExtensionSkillsResponse;
                list_extension_plugins LIST_EXTENSION_PLUGINS ListExtensionPlugins ListExtensionPluginsRequest ListExtensionPluginsResponse;
                list_extension_connectors LIST_EXTENSION_CONNECTORS ListExtensionConnectors ListExtensionConnectorsRequest ListExtensionConnectorsResponse;
                discover_extensions DISCOVER_EXTENSIONS DiscoverExtensions DiscoverExtensionsRequest DiscoverExtensionsResponse;
                get_skill_detail GET_SKILL_DETAIL GetSkillDetail GetSkillDetailRequest GetSkillDetailResponse;
                get_external_skill GET_EXTERNAL_SKILL GetExternalSkill GetExternalSkillRequest GetExternalSkillResponse;
            }
            agent::plugin_service {
                install_plugin INSTALL_PLUGIN InstallPlugin InstallPluginRequest InstallPluginResponse;
                update_plugin UPDATE_PLUGIN UpdatePlugin UpdatePluginRequest UpdatePluginResponse;
                remove_plugin REMOVE_PLUGIN RemovePlugin RemovePluginRequest RemovePluginResponse;
                set_plugin_pinned SET_PLUGIN_PINNED SetPluginPinned SetPluginPinnedRequest SetPluginPinnedResponse;
                add_plugin_marketplace ADD_PLUGIN_MARKETPLACE AddPluginMarketplace AddPluginMarketplaceRequest AddPluginMarketplaceResponse;
                update_plugin_marketplace UPDATE_PLUGIN_MARKETPLACE UpdatePluginMarketplace UpdatePluginMarketplaceRequest UpdatePluginMarketplaceResponse;
                remove_plugin_marketplace REMOVE_PLUGIN_MARKETPLACE RemovePluginMarketplace RemovePluginMarketplaceRequest RemovePluginMarketplaceResponse;
                get_plugin_pane GET_PLUGIN_PANE GetPluginPane GetPluginPaneRequest GetPluginPaneResponse;
                set_plugin_enabled SET_PLUGIN_ENABLED SetPluginEnabled SetPluginEnabledRequest SetPluginEnabledResponse;
                set_plugin_approval SET_PLUGIN_APPROVAL SetPluginApproval SetPluginApprovalRequest SetPluginApprovalResponse;
                list_plugins LIST_PLUGINS ListPlugins ListPluginsRequest ListPluginsResponse;
                list_plugin_ui LIST_PLUGIN_UI ListPluginUi ListPluginUiRequest ListPluginUiResponse;
            }
            agent::library_service {
                export_session EXPORT_SESSION ExportSession ExportSessionRequest ExportSessionResponse;
                save_auto_memory_file SAVE_AUTO_MEMORY_FILE SaveAutoMemoryFile SaveAutoMemoryFileRequest SaveAutoMemoryFileResponse;
                delete_auto_memory_file DELETE_AUTO_MEMORY_FILE DeleteAutoMemoryFile DeleteAutoMemoryFileRequest DeleteAutoMemoryFileResponse;
                list_auto_memory LIST_AUTO_MEMORY ListAutoMemory ListAutoMemoryRequest ListAutoMemoryResponse;
                search_transcripts SEARCH_TRANSCRIPTS SearchTranscripts SearchTranscriptsRequest SearchTranscriptsResponse;
                create_artifact_ticket CREATE_ARTIFACT_TICKET CreateArtifactTicket CreateArtifactTicketRequest CreateArtifactTicketResponse;
            }
            library::artifact_service {
                list_artifacts LIST_ARTIFACTS ListArtifacts ListArtifactsRequest ListArtifactsResponse;
                get_artifact GET_ARTIFACT GetArtifact GetArtifactRequest GetArtifactResponse;
                open_artifact OPEN_ARTIFACT OpenArtifact OpenArtifactRequest OpenArtifactResponse;
                update_artifact UPDATE_ARTIFACT UpdateArtifact UpdateArtifactRequest UpdateArtifactResponse;
                delete_artifact DELETE_ARTIFACT DeleteArtifact DeleteArtifactRequest DeleteArtifactResponse;
            }
            speech::speech_service {
                set_provider_key SET_PROVIDER_KEY SetProviderKey SetProviderKeyRequest SetProviderKeyResponse;
                clear_provider_key CLEAR_PROVIDER_KEY ClearProviderKey ClearProviderKeyRequest ClearProviderKeyResponse;
            }
            mcp::mcp_service {
                start_oauth START_O_AUTH StartOAuth StartOAuthRequest StartOAuthResponse;
                get_oauth_flow GET_O_AUTH_FLOW GetOAuthFlow GetOAuthFlowRequest GetOAuthFlowResponse;
                revoke_auth REVOKE_AUTH RevokeAuth RevokeAuthRequest RevokeAuthResponse;
            }
            agent::local_tracker_service {
                list_all_knowledge_sources LIST_ALL_KNOWLEDGE_SOURCES ListAllKnowledgeSources ListAllKnowledgeSourcesRequest ListAllKnowledgeSourcesResponse;
                browse_knowledge BROWSE_KNOWLEDGE BrowseKnowledge BrowseKnowledgeRequest BrowseKnowledgeResponse;
                search_all_knowledge SEARCH_ALL_KNOWLEDGE SearchAllKnowledge SearchAllKnowledgeRequest SearchAllKnowledgeResponse;
                read_knowledge READ_KNOWLEDGE ReadKnowledge ReadKnowledgeRequest ReadKnowledgeResponse;
                list_local_tracker_connections LIST_LOCAL_TRACKER_CONNECTIONS ListLocalTrackerConnections ListLocalTrackerConnectionsRequest ListLocalTrackerConnectionsResponse;
                save_local_tracker_connection SAVE_LOCAL_TRACKER_CONNECTION SaveLocalTrackerConnection SaveLocalTrackerConnectionRequest SaveLocalTrackerConnectionResponse;
                delete_local_tracker_connection DELETE_LOCAL_TRACKER_CONNECTION DeleteLocalTrackerConnection DeleteLocalTrackerConnectionRequest DeleteLocalTrackerConnectionResponse;
                test_local_tracker_connection TEST_LOCAL_TRACKER_CONNECTION TestLocalTrackerConnection TestLocalTrackerConnectionRequest TestLocalTrackerConnectionResponse;
                search_local_tracker_issues SEARCH_LOCAL_TRACKER_ISSUES SearchLocalTrackerIssues SearchLocalTrackerIssuesRequest SearchLocalTrackerIssuesResponse;
                get_local_tracker_issue GET_LOCAL_TRACKER_ISSUE GetLocalTrackerIssue GetLocalTrackerIssueRequest GetLocalTrackerIssueResponse;
                list_local_tracker_fields LIST_LOCAL_TRACKER_FIELDS ListLocalTrackerFields ListLocalTrackerFieldsRequest ListLocalTrackerFieldsResponse;
                start_local_tracker_oauth START_LOCAL_TRACKER_O_AUTH StartLocalTrackerOAuth StartLocalTrackerOAuthRequest StartLocalTrackerOAuthResponse;
                get_local_tracker_oauth GET_LOCAL_TRACKER_O_AUTH GetLocalTrackerOAuth GetLocalTrackerOAuthRequest GetLocalTrackerOAuthResponse;
                sync_local_trackers SYNC_LOCAL_TRACKERS SyncLocalTrackers SyncLocalTrackersRequest SyncLocalTrackersResponse;
                prepare_issue_session PREPARE_ISSUE_SESSION PrepareIssueSession PrepareIssueSessionRequest PrepareIssueSessionResponse;
                list_folder_projects LIST_FOLDER_PROJECTS ListFolderProjects ListFolderProjectsRequest ListFolderProjectsResponse;
                set_folder_project SET_FOLDER_PROJECT SetFolderProject SetFolderProjectRequest SetFolderProjectResponse;
                list_local_provider_projects LIST_LOCAL_PROVIDER_PROJECTS ListLocalProviderProjects ListLocalProviderProjectsRequest ListLocalProviderProjectsResponse;
            }
            library::board_service {
                list_boards LIST_BOARDS ListBoards ListBoardsRequest ListBoardsResponse;
                get_board GET_BOARD GetBoard GetBoardRequest GetBoardResponse;
                update_board UPDATE_BOARD UpdateBoard UpdateBoardRequest UpdateBoardResponse;
                delete_board DELETE_BOARD DeleteBoard DeleteBoardRequest DeleteBoardResponse;
                list_cards LIST_CARDS ListCards ListCardsRequest ListCardsResponse;
                get_card GET_CARD GetCard GetCardRequest GetCardResponse;
                create_card CREATE_CARD CreateCard CreateCardRequest CreateCardResponse;
                update_card UPDATE_CARD UpdateCard UpdateCardRequest UpdateCardResponse;
                move_card MOVE_CARD MoveCard MoveCardRequest MoveCardResponse;
                delete_card DELETE_CARD DeleteCard DeleteCardRequest DeleteCardResponse;
                retry_card_output RETRY_CARD_OUTPUT RetryCardOutput RetryCardOutputRequest RetryCardOutputResponse;
                link_card LINK_CARD LinkCard LinkCardRequest LinkCardResponse;
                relate_card RELATE_CARD RelateCard RelateCardRequest RelateCardResponse;
                comment_card COMMENT_CARD CommentCard CommentCardRequest CommentCardResponse;
                delete_card_comment DELETE_CARD_COMMENT DeleteCardComment DeleteCardCommentRequest DeleteCardCommentResponse;
                prepare_card_session PREPARE_CARD_SESSION PrepareCardSession PrepareCardSessionRequest PrepareCardSessionResponse;
                link_session_pull_request LINK_SESSION_PULL_REQUEST LinkSessionPullRequest LinkSessionPullRequestRequest LinkSessionPullRequestResponse;
                sync_board SYNC_BOARD SyncBoard SyncBoardRequest SyncBoardResponse;
                list_saved_views LIST_SAVED_VIEWS ListSavedViews ListSavedViewsRequest ListSavedViewsResponse;
                save_view SAVE_VIEW SaveView SaveViewRequest SaveViewResponse;
                delete_saved_view DELETE_SAVED_VIEW DeleteSavedView DeleteSavedViewRequest DeleteSavedViewResponse;
                create_board CREATE_BOARD CreateBoard CreateBoardRequest CreateBoardResponse;
            }
            library::project_service {
                get_project GET_PROJECT GetProject GetProjectRequest GetProjectResponse;
                delete_project DELETE_PROJECT DeleteProject DeleteProjectRequest DeleteProjectResponse;
                set_project_shares SET_PROJECT_SHARES SetProjectShares SetProjectSharesRequest SetProjectSharesResponse;
                ensure_default_project ENSURE_DEFAULT_PROJECT EnsureDefaultProject EnsureDefaultProjectRequest EnsureDefaultProjectResponse;
                list_provider_projects LIST_PROVIDER_PROJECTS ListProviderProjects ListProviderProjectsRequest ListProviderProjectsResponse;
                list_project_members LIST_PROJECT_MEMBERS ListProjectMembers ListProjectMembersRequest ListProjectMembersResponse;
                list_projects LIST_PROJECTS ListProjects ListProjectsRequest ListProjectsResponse;
                create_project CREATE_PROJECT CreateProject CreateProjectRequest CreateProjectResponse;
                update_project UPDATE_PROJECT UpdateProject UpdateProjectRequest UpdateProjectResponse;
            }
            agent::real_browser_service {
                get_real_chrome GET_REAL_CHROME GetRealChrome GetRealChromeRequest GetRealChromeResponse;
                revoke_browser_site REVOKE_BROWSER_SITE RevokeBrowserSite RevokeBrowserSiteRequest RevokeBrowserSiteResponse;
                record_browser RECORD_BROWSER RecordBrowser RecordBrowserRequest RecordBrowserResponse;
            }
            library::tracker_connection_service {
                list_tracker_connections LIST_TRACKER_CONNECTIONS ListTrackerConnections ListTrackerConnectionsRequest ListTrackerConnectionsResponse;
                put_tracker_connection PUT_TRACKER_CONNECTION PutTrackerConnection PutTrackerConnectionRequest PutTrackerConnectionResponse;
                delete_tracker_connection DELETE_TRACKER_CONNECTION DeleteTrackerConnection DeleteTrackerConnectionRequest DeleteTrackerConnectionResponse;
                test_tracker_connection TEST_TRACKER_CONNECTION TestTrackerConnection TestTrackerConnectionRequest TestTrackerConnectionResponse;
                search_connection_issues SEARCH_CONNECTION_ISSUES SearchConnectionIssues SearchConnectionIssuesRequest SearchConnectionIssuesResponse;
                list_connection_fields LIST_CONNECTION_FIELDS ListConnectionFields ListConnectionFieldsRequest ListConnectionFieldsResponse;
                start_tracker_oauth START_TRACKER_O_AUTH StartTrackerOAuth StartTrackerOAuthRequest StartTrackerOAuthResponse;
            }
            llm::usage_service {
                get_my_usage GET_MY_USAGE GetMyUsage GetMyUsageRequest GetMyUsageResponse;
                get_usage GET_USAGE GetUsage GetUsageRequest GetUsageResponse;
            }
            auth::device_auth_service {
                change_password CHANGE_PASSWORD ChangePassword ChangePasswordRequest ChangePasswordResponse;
                get_me GET_ME GetMe GetMeRequest GetMeResponse;
                update_me UPDATE_ME UpdateMe UpdateMeRequest UpdateMeResponse;
                list_devices LIST_DEVICES ListDevices ListDevicesRequest ListDevicesResponse;
                revoke_device REVOKE_DEVICE RevokeDevice RevokeDeviceRequest RevokeDeviceResponse;
            }
            llm::image_service {
                get_image_settings GET_IMAGE_SETTINGS GetImageSettings GetImageSettingsRequest GetImageSettingsResponse;
                set_image_default SET_IMAGE_DEFAULT SetImageDefault SetImageDefaultRequest SetImageDefaultResponse;
                add_image_model ADD_IMAGE_MODEL AddImageModel AddImageModelRequest AddImageModelResponse;
                update_image_model UPDATE_IMAGE_MODEL UpdateImageModel UpdateImageModelRequest UpdateImageModelResponse;
                remove_image_model REMOVE_IMAGE_MODEL RemoveImageModel RemoveImageModelRequest RemoveImageModelResponse;
            }
            agent::ssh_host_service {
                list_ssh_hosts LIST_SSH_HOSTS ListSshHosts ListSshHostsRequest ListSshHostsResponse;
                save_ssh_host SAVE_SSH_HOST SaveSshHost SaveSshHostRequest SaveSshHostResponse;
                delete_ssh_host DELETE_SSH_HOST DeleteSshHost DeleteSshHostRequest DeleteSshHostResponse;
                check_ssh_host_key CHECK_SSH_HOST_KEY CheckSshHostKey CheckSshHostKeyRequest CheckSshHostKeyResponse;
                trust_ssh_host_key TRUST_SSH_HOST_KEY TrustSshHostKey TrustSshHostKeyRequest TrustSshHostKeyResponse;
                forget_ssh_host_key FORGET_SSH_HOST_KEY ForgetSshHostKey ForgetSshHostKeyRequest ForgetSshHostKeyResponse;
                disconnect_ssh_host DISCONNECT_SSH_HOST DisconnectSshHost DisconnectSshHostRequest DisconnectSshHostResponse;
                list_ssh_connections LIST_SSH_CONNECTIONS ListSshConnections ListSshConnectionsRequest ListSshConnectionsResponse;
            }
            auth::mfa_service {
                get_mfa_status GET_MFA_STATUS GetMfaStatus GetMfaStatusRequest GetMfaStatusResponse;
                start_mfa_enrollment START_MFA_ENROLLMENT StartMfaEnrollment StartMfaEnrollmentRequest StartMfaEnrollmentResponse;
                confirm_mfa_enrollment CONFIRM_MFA_ENROLLMENT ConfirmMfaEnrollment ConfirmMfaEnrollmentRequest ConfirmMfaEnrollmentResponse;
                disable_mfa DISABLE_MFA DisableMfa DisableMfaRequest DisableMfaResponse;
                regenerate_recovery_codes REGENERATE_RECOVERY_CODES RegenerateRecoveryCodes RegenerateRecoveryCodesRequest RegenerateRecoveryCodesResponse;
            }
            sync::sync_service {
                list_changes LIST_CHANGES ListChanges ListChangesRequest ListChangesResponse;
                put_document PUT_DOCUMENT PutDocument PutDocumentRequest PutDocumentResponse;
                delete_document DELETE_DOCUMENT DeleteDocument DeleteDocumentRequest DeleteDocumentResponse;
            }
            auth::directory_service {
                get_my_access GET_MY_ACCESS GetMyAccess GetMyAccessRequest GetMyAccessResponse;
            }
            auth::billing_service {
                export_usage_csv EXPORT_USAGE_CSV ExportUsageCsv ExportUsageCsvRequest ExportUsageCsvResponse;
            }
            vcs::vcs_service {
                list_vcs_connections LIST_CONNECTIONS ListVcsConnections ListConnectionsRequest ListConnectionsResponse;
            }
            library::knowledge_service {
                create_knowledge_document CREATE_KNOWLEDGE_DOCUMENT CreateKnowledgeDocument CreateKnowledgeDocumentRequest CreateKnowledgeDocumentResponse;
                update_knowledge_document UPDATE_KNOWLEDGE_DOCUMENT UpdateKnowledgeDocument UpdateKnowledgeDocumentRequest UpdateKnowledgeDocumentResponse;
                delete_knowledge_document DELETE_KNOWLEDGE_DOCUMENT DeleteKnowledgeDocument DeleteKnowledgeDocumentRequest DeleteKnowledgeDocumentResponse;
            }
            llm::provider_service {
                get_search GET_SEARCH GetSearch GetSearchRequest GetSearchResponse;
                set_search_default SET_SEARCH_DEFAULT SetSearchDefault SetSearchDefaultRequest SetSearchDefaultResponse;
                set_my_search SET_MY_SEARCH SetMySearch SetMySearchRequest SetMySearchResponse;
                get_classifier GET_CLASSIFIER GetClassifier GetClassifierRequest GetClassifierResponse;
                set_classifier SET_CLASSIFIER SetClassifier SetClassifierRequest SetClassifierResponse;
                get_my_classifier GET_MY_CLASSIFIER GetMyClassifier GetMyClassifierRequest GetMyClassifierResponse;
                set_my_classifier SET_MY_CLASSIFIER SetMyClassifier SetMyClassifierRequest SetMyClassifierResponse;
                set_slots SET_SLOTS SetSlots SetSlotsRequest SetSlotsResponse;
                test_provider TEST_PROVIDER TestProvider TestProviderRequest TestProviderResponse;
                discover_models DISCOVER_MODELS DiscoverModels DiscoverModelsRequest DiscoverModelsResponse;
                add_model ADD_MODEL AddModel AddModelRequest AddModelResponse;
                remove_model REMOVE_MODEL RemoveModel RemoveModelRequest RemoveModelResponse;
                add_provider_credential ADD_PROVIDER_CREDENTIAL AddProviderCredential AddProviderCredentialRequest AddProviderCredentialResponse;
                update_provider_credential UPDATE_PROVIDER_CREDENTIAL UpdateProviderCredential UpdateProviderCredentialRequest UpdateProviderCredentialResponse;
                delete_provider_credential DELETE_PROVIDER_CREDENTIAL DeleteProviderCredential DeleteProviderCredentialRequest DeleteProviderCredentialResponse;
                list_providers LIST_PROVIDERS ListProviders ListProvidersRequest ListProvidersResponse;
                list_presets LIST_PRESETS ListPresets ListPresetsRequest ListPresetsResponse;
                get_slots GET_SLOTS GetSlots GetSlotsRequest GetSlotsResponse;
                create_provider CREATE_PROVIDER CreateProvider CreateProviderRequest CreateProviderResponse;
                update_provider UPDATE_PROVIDER UpdateProvider UpdateProviderRequest UpdateProviderResponse;
                delete_provider DELETE_PROVIDER DeleteProvider DeleteProviderRequest DeleteProviderResponse;
            }
        }
    };
}

macro_rules! define_service {
    ($($package:ident::$service:ident { $($method:ident $path:ident $variant:ident $request:ident $response:ident;)* })*) => {
        /// A generated request and its matching typed reply, consumed by the runtime.
        pub enum Query {
            /// Reopen only the selected browser session without changing window selection.
            ResumeBrowserSession(Box<Call<String, ()>>),
            /// Distinguish a closed local session when opening the browser stream.
            OpenSessionBrowser(Box<Call<agent::v1::OpenBrowserRequest, Option<agent::v1::OpenBrowserResponse>>>),
            /// Retrieve the file on the same connection that issued its ticket.
            ArtifactContent(Box<Call<library::v1::GetArtifactRequest, Vec<u8>>>),
            /// Read the page screenshot without opening the page.
            ArtifactThumbnail(Box<Call<agent::v1::CreateArtifactTicketRequest, Vec<u8>>>),
            $($(
                #[doc = concat!("Dispatch ", stringify!($request), " on the active connection.")]
                $variant(Box<Call<$package::v1::$request, $package::v1::$response>>),
            )*)*
        }

        impl Service {
            /// Resume the selected local session using the connection's own working directory.
            pub async fn resume_browser_session(&self, id: String) -> Result<(), String> {
                self.request(id, |call| Command::Query(Query::ResumeBrowserSession(call))).await
            }

            /// Return None only when the selected local session needs reopening.
            pub async fn open_session_browser(&self, request: agent::v1::OpenBrowserRequest) -> Result<Option<agent::v1::OpenBrowserResponse>, String> {
                self.request(request, |call| Command::Query(Query::OpenSessionBrowser(call))).await
            }

            /// Read an artifact version from the current sidecar.
            pub async fn artifact_content(&self, request: library::v1::GetArtifactRequest) -> Result<Vec<u8>, String> {
                self.request(request, |call| Command::Query(Query::ArtifactContent(call))).await
            }

            /// Read a page thumbnail from the current sidecar.
            pub async fn artifact_thumbnail(&self, request: agent::v1::CreateArtifactTicketRequest) -> Result<Vec<u8>, String> {
                self.request(request, |call| Command::Query(Query::ArtifactThumbnail(call))).await
            }

            $($(
                #[doc = concat!("Submit ", stringify!($request), " and receive ", stringify!($response), ".")]
                pub async fn $method(&self, request: $package::v1::$request) -> Result<$package::v1::$response, String> {
                    self.request(request, |call| Command::Query(Query::$variant(call))).await
                }
            )*)*
        }
    };
}

feature_queries!(define_service);
