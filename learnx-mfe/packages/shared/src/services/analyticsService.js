import { apiClient } from './apiClient.js';

function normalizeTopic(topic) {
  return topic ? apiClient.toFrontend(topic, ['topicId', 'subjectId', 'id']) : topic;
}

export const analyticsService = {
  async getMyAnalytics() {
    const data = await apiClient.request('/analytics/me');
    if (!data) return null;
    const mastery = data.mastery || {};
    return {
      ...data,
      studentSummary: apiClient.toFrontend(data.studentSummary, ['id']),
      mastery: {
        ...mastery,
        strongTopics: (mastery.strongTopics || []).map(normalizeTopic),
        developingTopics: (mastery.developingTopics || []).map(normalizeTopic),
        weakTopics: (mastery.weakTopics || []).map(normalizeTopic),
        notStartedTopics: (mastery.notStartedTopics || []).map(normalizeTopic),
        reviewDueTopics: (mastery.reviewDueTopics || []).map(normalizeTopic),
        topics: (mastery.topics || []).map(normalizeTopic),
        recommendedTopic: normalizeTopic(mastery.recommendedTopic || null),
      },
    };
  },
};
