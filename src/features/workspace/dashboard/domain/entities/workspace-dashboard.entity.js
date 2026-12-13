export class WorkspaceDashboardEntity {
  constructor({
    overview,
    recentProjects = [],
    recentAgents = [],
    recentConversations = [],
    conversationStatusBreakdown = null,
  }) {
    this.overview = overview;
    this.recentProjects = recentProjects;
    this.recentAgents = recentAgents;
    this.recentConversations = recentConversations;
    this.conversationStatusBreakdown = conversationStatusBreakdown;
  }

  toJSON() {
    return {
      overview: this.overview,
      recentProjects: this.recentProjects,
      recentAgents: this.recentAgents,
      recentConversations: this.recentConversations,
      conversationStatusBreakdown: this.conversationStatusBreakdown,
    };
  }
}
