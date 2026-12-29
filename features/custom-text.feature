Feature: My text
  Scenario: Save custom text for practice
    Given the app is open
    When I choose the "Speaking" practice kind
    And I choose the "My text" source
    And I enter custom text "Hello world. This is my text."
    And I save the custom text
    Then I see "2 sentences" in the custom text summary

  Scenario: Edit saved custom text
    Given I have saved custom text "Hello world. This is my text."
    When I edit the custom text
    Then the custom text editor is shown

  Scenario: Cancel editing keeps the saved custom text
    Given I have saved custom text "Hello world. This is my text."
    When I edit the custom text
    And I enter custom text "This unsaved edit has only one sentence"
    And I cancel editing the custom text
    Then the custom text editor is hidden
    And I see "2 sentences" in the custom text summary

  Scenario: Clear saved custom text
    Given I have saved custom text "Hello world. This is my text."
    When I clear the custom text
    Then the custom text editor is shown
    And the custom text editor is empty
    And I do not see the custom text summary
