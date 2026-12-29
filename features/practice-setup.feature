Feature: Practice setup
  As a learner
  I want to choose what and how to practise
  So I can start a session that fits my goal

  Scenario: Practice kinds are available
    Given the app is open
    Then I see the practice kinds "Speaking", "Dictation", and "Reading"

  Scenario: Choosing a kind shows topic chooser, duration options, and extra practice
    Given the app is open
    When I choose the "Speaking" practice kind
    Then I see the topic chooser and duration options
    And I see the extra practice button

  Scenario: Start a Speaking session from a topic
    Given the app is open
    When I choose the "Speaking" practice kind
    And I choose the "Topic" source
    And I choose the "5 min" duration
    And I start the practice
    Then the Speaking practice screen is shown

  Scenario: Start a Dictation session from a topic
    Given the app is open
    When I choose the "Dictation" practice kind
    And I choose the "Topic" source
    And I choose the "Unlimited" duration
    And I start the practice
    Then the Dictation practice screen is shown
